const express = require('express');
const router = express.Router();
const { supabase } = require('../lib/supabase');
const { cacheService } = require('../lib/cache');
const { checkLimit } = require('../lib/limits');
const multer = require('multer');

// Configure multer for property images
const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 5 * 1024 * 1024, // 5MB limit per image
        files: 4 // Max 4 files
    }
});

const { router: subscriptionRoutes, getUserSubscriptionData } = require('./subscription');

// Public route for landing page discovery
router.get('/public', async (req, res) => {
    const { province, city, type, budget, limit = 6 } = req.query;

    try {
        let query = supabase
            .from('properties')
            .select('*')
            .eq('is_public', true) // Only show properties explicitly marked as public
            .eq('is_available', true) // Only show available properties
            .order('created_at', { ascending: false })
            .limit(parseInt(limit));

        if (province) query = query.ilike('province', `%${province}%`);
        if (city) query = query.ilike('city', `%${city}%`);
        if (type) query = query.ilike('type', `%${type}%`);

        if (budget) {
            if (budget === '5000+') {
                query = query.gte('rent', 5000);
            } else {
                const [min, max] = budget.split('-').map(Number);
                if (!isNaN(min)) query = query.gte('rent', min);
                if (!isNaN(max)) query = query.lte('rent', max);
            }
        }

        const { data, error } = await query;

        if (error) throw error;
        res.json(data || []);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.get('/', async (req, res) => {
    const { page = 1, limit = 20, searchTerm = '' } = req.query;
    const userId = req.user.id;
    const cacheKey = cacheService.generateKey('properties', { userId, page, limit, searchTerm });

    try {
        // Try to get from cache
        const cachedData = await cacheService.get(cacheKey);
        if (cachedData) {
            return res.json({ ...cachedData, _cached: true });
        }

        const from = (page - 1) * limit;
        const to = from + limit - 1;

        let query = supabase
            .from('properties')
            .select('*', { count: 'exact' })
            .eq('owner_id', userId)
            .order('created_at', { ascending: false })
            .range(from, to);

        if (searchTerm) {
            query = query.or(`title.ilike.%${searchTerm}%,address.ilike.%${searchTerm}%`);
        }

        const { data, count, error } = await query;

        if (error) throw error;

        const responseData = {
            items: data || [],
            count: count || 0,
            page: parseInt(page),
            limit: parseInt(limit),
            totalPages: Math.ceil((count || 0) / limit)
        };

        if (!searchTerm) {
            await cacheService.set(cacheKey, responseData);
        }
        res.json(responseData);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.post('/', upload.array('images', 4), async (req, res) => {
    try {
        const { propertyData: pData } = req.body;
        const propertyData = typeof pData === 'string' ? JSON.parse(pData) : pData;
        const files = req.files;
        const userId = req.user.id;

        // Force sync subscription data before checking limit to ensure we have the latest plan
        await getUserSubscriptionData(userId, req.user.email);

        // Check Subscription Limit
        const { allowed, limit, planId } = await checkLimit(userId, 'properties');
        if (!allowed) {
            return res.status(403).json({
                error: 'Limit Reached',
                message: `You have reached the limit of ${limit} properties for your ${planId} plan. Please upgrade to add more.`,
                code: 'LIMIT_REACHED'
            });
        }

        const cleanedData = { ...propertyData };
        if (cleanedData.rent === '') cleanedData.rent = null;
        if (cleanedData.bedrooms === '') cleanedData.bedrooms = null;
        if (cleanedData.bathrooms === '') cleanedData.bathrooms = null;
        if (cleanedData.year_built === '') cleanedData.year_built = null;
        if (cleanedData.sq_ft === '') cleanedData.sq_ft = null;

        // Ensure is_available is boolean
        if (cleanedData.is_available !== undefined) {
            cleanedData.is_available = cleanedData.is_available === true || cleanedData.is_available === 'true';
        } else {
            cleanedData.is_available = true; // Default for new properties
        }

        // Construct address from parts if not provided but parts are available
        if (!cleanedData.address && cleanedData.street_address) {
            const parts = [
                cleanedData.street_address,
                cleanedData.apartment_number ? `Apt ${cleanedData.apartment_number}` : null,
                cleanedData.city,
                cleanedData.province,
                cleanedData.postal_code
            ].filter(Boolean);
            cleanedData.address = parts.join(', ');
        }

        // Handle Image Uploads
        let imageUrls = [];
        if (files && files.length > 0) {
            const uploadPromises = files.map(async (file, index) => {
                const fileExt = file.originalname.split('.').pop();
                const fileName = `${userId}/${Date.now()}_${index}_${Math.random().toString(36).substring(7)}.${fileExt}`;
                const filePath = `properties/${fileName}`;

                const { error: uploadError } = await supabase.storage
                    .from('property-images')
                    .upload(filePath, file.buffer, {
                        contentType: file.mimetype,
                        upsert: true
                    });

                if (uploadError) throw uploadError;

                const { data: { publicUrl } } = supabase.storage
                    .from('property-images')
                    .getPublicUrl(filePath);

                return { url: publicUrl, id: fileName };
            });

            imageUrls = await Promise.all(uploadPromises);
            cleanedData.images = imageUrls;
            // For backward compatibility
            if (imageUrls.length > 0) {
                cleanedData.image_url = imageUrls[0].url;
            }
        }

        const { data, error } = await supabase
            .from('properties')
            .insert([{ ...cleanedData, owner_id: userId }])
            .select();

        if (error) throw error;

        // Invalidate cache
        await cacheService.invalidatePattern('properties:*');

        res.json(data[0]);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.put('/:id', upload.array('images', 4), async (req, res) => {
    const { id } = req.params;
    try {
        const { propertyData: pData } = req.body;
        const propertyData = typeof pData === 'string' ? JSON.parse(pData) : pData;
        const files = req.files;
        const userId = req.user.id;

        const cleanedData = { ...propertyData };
        if (cleanedData.rent === '') cleanedData.rent = null;
        if (cleanedData.bedrooms === '') cleanedData.bedrooms = null;
        if (cleanedData.bathrooms === '') cleanedData.bathrooms = null;
        if (cleanedData.year_built === '') cleanedData.year_built = null;
        if (cleanedData.sq_ft === '') cleanedData.sq_ft = null;

        // Ensure is_available is boolean
        if (cleanedData.is_available !== undefined) {
            cleanedData.is_available = cleanedData.is_available === true || cleanedData.is_available === 'true';
        }

        // Construct address from parts if not provided but parts are available
        if (!cleanedData.address && cleanedData.street_address) {
            const parts = [
                cleanedData.street_address,
                cleanedData.apartment_number ? `Apt ${cleanedData.apartment_number}` : null,
                cleanedData.city,
                cleanedData.province,
                cleanedData.postal_code
            ].filter(Boolean);
            cleanedData.address = parts.join(', ');
        }

        // Handle Image Uploads (Merge with existing if any, or replace if full list provided)
        // If files are provided, we assume these are NEW images to be added or a full replacement
        // For simplicity, let's treat it as: if files are present, they replace the slots.
        // But usually, user might want to keep some and add some.
        // Let's assume propertyData.images contains the RETAINED images (urls) 
        // and files are NEW ones to add, up to a total of 4.

        let currentImages = Array.isArray(cleanedData.images) ? cleanedData.images : [];

        if (files && files.length > 0) {
            const availableSlots = 4 - currentImages.length;
            const filesToUpload = files.slice(0, Math.max(0, availableSlots));

            const uploadPromises = filesToUpload.map(async (file, index) => {
                const fileExt = file.originalname.split('.').pop();
                const fileName = `${userId}/${Date.now()}_${index}_${Math.random().toString(36).substring(7)}.${fileExt}`;
                const filePath = `properties/${fileName}`;

                const { error: uploadError } = await supabase.storage
                    .from('property-images')
                    .upload(filePath, file.buffer, {
                        contentType: file.mimetype,
                        upsert: true
                    });

                if (uploadError) throw uploadError;

                const { data: { publicUrl } } = supabase.storage
                    .from('property-images')
                    .getPublicUrl(filePath);

                return { url: publicUrl, id: fileName };
            });

            const newImages = await Promise.all(uploadPromises);
            currentImages = [...currentImages, ...newImages].slice(0, 4);
            cleanedData.images = currentImages;

            if (currentImages.length > 0) {
                cleanedData.image_url = currentImages[0].url;
            }
        }

        const { data, error } = await supabase
            .from('properties')
            .update(cleanedData)
            .eq('id', id)
            .eq('owner_id', req.user.id)
            .select();

        if (error) throw error;

        // Invalidate cache
        await cacheService.invalidatePattern('properties:*');

        res.json(data[0]);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.get('/:id', async (req, res) => {
    const { id } = req.params;
    const cacheKey = `property:${id}`;

    try {
        const cachedData = await cacheService.get(cacheKey);
        if (cachedData) {
            return res.json(cachedData);
        }

        const { data, error } = await supabase
            .from('properties')
            .select('*')
            .eq('id', id)
            .eq('owner_id', req.user.id)
            .single();

        if (error) throw error;

        await cacheService.set(cacheKey, data);

        res.json(data);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.delete('/:id', async (req, res) => {
    const { id } = req.params;
    try {
        const { error } = await supabase
            .from('properties')
            .delete()
            .eq('id', id)
            .eq('owner_id', req.user.id);

        if (error) throw error;

        // Invalidate cache
        await cacheService.invalidatePattern('properties:*');
        await cacheService.delete(`property:${id}`);

        res.json({ id });
    } catch (error) {
        res.status(400).json({ error: error.message, code: error.code });
    }
});

module.exports = router;
