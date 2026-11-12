const express = require('express');
const router = express.Router();
const { supabase } = require('../lib/supabase');
const { cacheService } = require('../lib/cache');
const { checkLimit } = require('../lib/limits');

router.get('/', async (req, res) => {
    const { page = 1, limit = 20, searchTerm = '' } = req.query;
    const userId = req.user.id;
    const cacheKey = cacheService.generateKey('tenants', { userId, page, limit, searchTerm });

    try {
        const cachedData = await cacheService.get(cacheKey);
        if (cachedData) {
            return res.json(cachedData);
        }

        const from = (page - 1) * limit;
        const to = from + limit - 1;

        let query = supabase
            .from('tenants')
            .select('*', { count: 'exact' })
            .eq('owner_id', userId)
            .order('created_at', { ascending: false })
            .range(from, to);

        if (searchTerm) {
            query = query.or(`name.ilike.%${searchTerm}%,email.ilike.%${searchTerm}%`);
        }

        const { data, count, error } = await query;

        if (error) throw error;

        const responseData = { items: data || [], count: count || 0, page: parseInt(page) };
        await cacheService.set(cacheKey, responseData);

        res.json(responseData);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.post('/', async (req, res) => {
    const { tenantData } = req.body;
    const userId = req.user.id;
    try {
        // Check Subscription Limit
        const { allowed, limit, planId } = await checkLimit(userId, 'tenants');
        if (!allowed) {
            return res.status(403).json({
                error: 'Limit Reached',
                message: `You have reached the limit of ${limit} tenants for your ${planId} plan. Please upgrade to add more.`,
                code: 'LIMIT_REACHED'
            });
        }
        // Check for duplicate email
        const { data: existingTenants, error: checkError } = await supabase
            .from('tenants')
            .select('id, email')
            .eq('owner_id', userId)
            .ilike('email', tenantData.email.trim());

        if (checkError) throw checkError;

        if (existingTenants && existingTenants.length > 0) {
            return res.status(400).json({ error: 'This email is already assigned to another tenant' });
        }

        const { id, ...cleanTenantData } = tenantData;

        const { data, error } = await supabase
            .from('tenants')
            .insert([{ ...cleanTenantData, owner_id: userId }])
            .select();

        if (error) throw error;

        // Invalidate cache
        await cacheService.invalidatePattern('tenants:*');

        res.json(data[0]);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.put('/:id', async (req, res) => {
    const { id } = req.params;
    const { tenantData } = req.body;
    const userId = req.user.id;
    try {
        // Check for duplicate email (excluding current tenant)
        // Only run this check if email is being updated
        if (tenantData.email) {
            const { data: existingTenants, error: checkError } = await supabase
                .from('tenants')
                .select('id, email')
                .eq('owner_id', userId)
                .ilike('email', tenantData.email.trim());

            if (checkError) throw checkError;

            const duplicates = existingTenants?.filter(t => t.id !== id) || [];
            if (duplicates.length > 0) {
                return res.status(400).json({ error: 'This email is already assigned to another tenant' });
            }
        }



        const { data, error } = await supabase
            .from('tenants')
            .update(tenantData)
            .eq('id', id)
            .eq('owner_id', userId)
            .select();

        if (error) throw error;

        // Invalidate cache
        await cacheService.invalidatePattern('tenants:*');

        res.json(data[0]);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.get('/:id', async (req, res) => {
    const { id } = req.params;
    const cacheKey = `tenant:${id}`;

    try {
        const cachedData = await cacheService.get(cacheKey);
        if (cachedData) {
            return res.json({ ...cachedData, _cached: true });
        }

        const { data, error } = await supabase
            .from('tenants')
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
            .from('tenants')
            .delete()
            .eq('id', id)
            .eq('owner_id', req.user.id);

        if (error) throw error;

        // Invalidate cache
        await cacheService.invalidatePattern('tenants:*');
        await cacheService.delete(`tenant:${id}`);

        res.json({ id });
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

module.exports = router;
