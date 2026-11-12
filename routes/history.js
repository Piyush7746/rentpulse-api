const express = require('express');
const router = express.Router();
const { supabase } = require('../lib/supabase');
const { cacheService } = require('../lib/cache');

router.get('/properties', async (req, res) => {
    const { propertyId } = req.query;
    const userId = req.user.id;
    const cacheKey = cacheService.generateKey('history:properties', { userId, propertyId });

    try {
        const cachedData = await cacheService.get(cacheKey);
        if (cachedData) {
            return res.json(cachedData);
        }

        let query = supabase
            .from('property_history')
            .select(`
        *,
        property:properties(title, address),
        tenant:tenants(name, email),
        lease:leases(*)
      `)
            .eq('owner_id', userId)
            .order('created_at', { ascending: false });

        if (propertyId) {
            query = query.eq('property_id', propertyId);
        }

        const { data, error } = await query;

        if (error && !error.message.includes('Could not find the table')) {
            throw error;
        }

        const responseData = data || [];
        await cacheService.set(cacheKey, responseData);
        res.json(responseData);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.get('/tenants', async (req, res) => {
    const { tenantId } = req.query;
    const userId = req.user.id;
    const cacheKey = cacheService.generateKey('history:tenants', { userId, tenantId });

    try {
        const cachedData = await cacheService.get(cacheKey);
        if (cachedData) {
            return res.json(cachedData);
        }

        let query = supabase
            .from('tenant_history')
            .select(`
        *,
        tenant:tenants(name, email),
        property:properties(title, address),
        lease:leases(*)
      `)
            .eq('owner_id', userId)
            .order('created_at', { ascending: false });

        if (tenantId) {
            query = query.eq('tenant_id', tenantId);
        }

        const { data, error } = await query;

        if (error && !error.message.includes('Could not find the table')) {
            throw error;
        }

        const responseData = data || [];
        await cacheService.set(cacheKey, responseData);
        res.json(responseData);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.post('/properties', async (req, res) => {
    const { historyData } = req.body;
    const userId = req.user.id;
    try {
        const { data, error } = await supabase
            .rpc('create_property_history', {
                p_owner_id: userId,
                p_property_id: historyData.property_id,
                p_tenant_id: historyData.tenant_id || null,
                p_lease_id: historyData.lease_id || null,
                p_activity_type: historyData.activity_type,
                p_title: historyData.title,
                p_description: historyData.description || '',
                p_metadata: historyData.metadata || {},
                p_property_snapshot: historyData.property_snapshot || null,
                p_tenant_snapshot: historyData.tenant_snapshot || null
            });

        if (error) throw error;

        // Invalidate cache
        await cacheService.invalidatePattern('history:properties:*');

        res.json(data);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.post('/tenants', async (req, res) => {
    const { historyData } = req.body;
    const userId = req.user.id;
    try {
        const { data, error } = await supabase
            .rpc('create_tenant_history', {
                p_owner_id: userId,
                p_tenant_id: historyData.tenant_id,
                p_property_id: historyData.property_id || null,
                p_lease_id: historyData.lease_id || null,
                p_activity_type: historyData.activity_type,
                p_title: historyData.title,
                p_description: historyData.description || '',
                p_amount: historyData.amount || 0,
                p_metadata: historyData.metadata || {},
                p_tenant_snapshot: historyData.tenant_snapshot || null,
                p_property_snapshot: historyData.property_snapshot || null
            });

        if (error) throw error;

        // Invalidate cache
        await cacheService.invalidatePattern('history:tenants:*');

        res.json(data);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

module.exports = router;
