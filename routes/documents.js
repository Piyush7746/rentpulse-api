const express = require('express');
const router = express.Router();
const multer = require('multer');
const { supabase } = require('../lib/supabase');
const { cacheService } = require('../lib/cache');
const { checkFeatureAccess } = require('../lib/limits');

const upload = multer({ storage: multer.memoryStorage() });

router.get('/', async (req, res) => {
    const userId = req.user.id;

    // Check Feature Access
    const { allowed, planId } = await checkFeatureAccess(userId, 'documents', req.method);
    if (!allowed) {
        return res.status(403).json({
            error: 'Feature Locked',
            message: `Documents are locked for your ${planId} plan. Please upgrade to access this feature.`,
            code: 'FEATURE_LOCKED'
        });
    }

    const cacheKey = cacheService.generateKey('documents', { userId });

    try {
        const cachedData = await cacheService.get(cacheKey);
        if (cachedData) {
            return res.json(cachedData);
        }

        const { data, error } = await supabase
            .from('documents')
            .select('*')
            .eq('owner_id', userId)
            .order('created_at', { ascending: false });

        if (error && !error.message.includes('Could not find the table')) {
            throw error;
        }

        if (data && data.length > 0) {
            const propertyIds = [...new Set(data.map(d => d.property_id).filter(Boolean))];
            const tenantIds = [...new Set(data.map(d => d.tenant_id).filter(Boolean))];

            const [propertiesData, tenantsData] = await Promise.all([
                propertyIds.length > 0
                    ? supabase.from('properties').select('*').in('id', propertyIds).eq('owner_id', userId)
                    : { data: [] },
                tenantIds.length > 0
                    ? supabase.from('tenants').select('*').in('id', tenantIds).eq('owner_id', userId)
                    : { data: [] }
            ]);

            const propertiesMap = new Map((propertiesData.data || []).map(p => [p.id, p]));
            const tenantsMap = new Map((tenantsData.data || []).map(t => [t.id, t]));

            const enriched = data.map(doc => ({
                ...doc,
                property: propertiesMap.get(doc.property_id) || null,
                tenant: tenantsMap.get(doc.tenant_id) || null
            }));

            await cacheService.set(cacheKey, enriched);
            return res.json(enriched);
        }

        const responseData = data || [];
        await cacheService.set(cacheKey, responseData);
        res.json(responseData);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.post('/', upload.single('file'), async (req, res) => {
    try {
        const { documentData: documentDataStr } = req.body;
        const userId = req.user.id;
        const docData = JSON.parse(documentDataStr);
        const file = req.file;

        const { file: _, ...cleanedData } = docData;
        if (cleanedData.property_id === '') cleanedData.property_id = null;
        if (cleanedData.tenant_id === '') cleanedData.tenant_id = null;
        if (cleanedData.lease_id === '') cleanedData.lease_id = null;
        if (cleanedData.maintenance_request_id === '') cleanedData.maintenance_request_id = null;

        let fileUrl = '';
        if (file) {
            const fileExt = file.originalname.split('.').pop();
            const fileName = `${userId}/${Date.now()}_${Math.random().toString(36).substring(7)}.${fileExt}`;

            const { error: uploadError } = await supabase.storage
                .from('documents')
                .upload(fileName, file.buffer, { contentType: file.mimetype });

            if (uploadError) throw uploadError;

            const { data: { publicUrl } } = supabase.storage
                .from('documents')
                .getPublicUrl(fileName);

            fileUrl = publicUrl;
            cleanedData.file_url = fileUrl;
            cleanedData.file_size = file.size;
            cleanedData.mime_type = file.mimetype;
            cleanedData.uploaded_by = userId;
        }

        const { data, error } = await supabase
            .from('documents')
            .insert([{
                ...cleanedData,
                owner_id: userId
            }])
            .select('*');

        if (error) throw error;

        let enrichedDoc = data[0];
        if (data[0]) {
            const [propertyData, tenantData] = await Promise.all([
                data[0].property_id
                    ? supabase.from('properties').select('*').eq('id', data[0].property_id).eq('owner_id', userId).single()
                    : { data: null },
                data[0].tenant_id
                    ? supabase.from('tenants').select('*').eq('id', data[0].tenant_id).eq('owner_id', userId).single()
                    : { data: null }
            ]);

            enrichedDoc = {
                ...data[0],
                property: propertyData.data,
                tenant: tenantData.data
            };
        }

        // Invalidate cache
        await cacheService.invalidatePattern('documents:*');

        res.json(enrichedDoc);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.put('/:id', upload.single('file'), async (req, res) => {
    const { id } = req.params;
    const userId = req.user.id;
    try {
        const { documentData: documentDataStr } = req.body;
        const docData = JSON.parse(documentDataStr);
        const file = req.file;

        const { file: _, property, tenant, properties, tenants, ...cleanedData } = docData;

        if (cleanedData.property_id === '') cleanedData.property_id = null;
        if (cleanedData.tenant_id === '') cleanedData.tenant_id = null;
        if (cleanedData.lease_id === '') cleanedData.lease_id = null;
        if (cleanedData.maintenance_request_id === '') cleanedData.maintenance_request_id = null;

        if (file) {
            // First, get the old file URL to delete it later
            const { data: oldDoc } = await supabase
                .from('documents')
                .select('file_url')
                .eq('id', id)
                .single();

            const fileExt = file.originalname.split('.').pop();
            const fileName = `${userId}/${Date.now()}_${Math.random().toString(36).substring(7)}.${fileExt}`;

            const { error: uploadError } = await supabase.storage
                .from('documents')
                .upload(fileName, file.buffer, { contentType: file.mimetype });

            if (uploadError) throw uploadError;

            const { data: { publicUrl } } = supabase.storage
                .from('documents')
                .getPublicUrl(fileName);

            cleanedData.file_url = publicUrl;
            cleanedData.file_size = file.size;
            cleanedData.mime_type = file.mimetype;

            // Delete old file if it exists and upload was successful
            if (oldDoc?.file_url) {
                try {
                    const oldPath = oldDoc.file_url.split('/storage/v1/object/public/documents/')[1];
                    if (oldPath) {
                        await supabase.storage.from('documents').remove([oldPath]);
                    }
                } catch (deleteError) {
                    console.error('Failed to delete old document file:', deleteError);
                    // Don't fail the whole request because deletion failed
                }
            }
        }

        const { data, error } = await supabase
            .from('documents')
            .update(cleanedData)
            .eq('id', id)
            .eq('owner_id', userId)
            .select('*');

        if (error) throw error;

        let enrichedDoc = data[0];
        if (data[0]) {
            const [propertyData, tenantData] = await Promise.all([
                data[0].property_id
                    ? supabase.from('properties').select('*').eq('id', data[0].property_id).eq('owner_id', userId).single()
                    : { data: null },
                data[0].tenant_id
                    ? supabase.from('tenants').select('*').eq('id', data[0].tenant_id).eq('owner_id', userId).single()
                    : { data: null }
            ]);

            enrichedDoc = {
                ...data[0],
                property: propertyData.data,
                tenant: tenantData.data
            };
        }

        // Invalidate cache
        await cacheService.invalidatePattern('documents:*');
        await cacheService.delete(`document:${id}`);

        res.json(enrichedDoc);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.delete('/:id', async (req, res) => {
    const { id } = req.params;
    const userId = req.user.id;
    try {
        const { data: docData } = await supabase
            .from('documents')
            .select('*')
            .eq('id', id)
            .eq('owner_id', userId)
            .single();

        let enrichedDoc = docData;

        if (docData) {
            const [propertyData, tenantData] = await Promise.all([
                docData.property_id ? supabase.from('properties').select('*').eq('id', docData.property_id).eq('owner_id', userId).single() : { data: null },
                docData.tenant_id ? supabase.from('tenants').select('*').eq('id', docData.tenant_id).eq('owner_id', userId).single() : { data: null }
            ]);
            enrichedDoc.property = propertyData.data;
            enrichedDoc.tenant = tenantData.data;
        }

        const { error } = await supabase
            .from('documents')
            .delete()
            .eq('id', id)
            .eq('owner_id', userId);

        if (error) throw error;

        // Invalidate cache
        await cacheService.invalidatePattern('documents:*');
        await cacheService.delete(`document:${id}`);

        res.json(enrichedDoc);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

module.exports = router;
