const express = require('express');
const router = express.Router();
const { supabase, createAdminClient } = require('../lib/supabase');
const { cacheService } = require('../lib/cache');
const { checkFeatureAccess } = require('../lib/limits');

router.get('/', async (req, res) => {
    const userId = req.user.id;

    // Skip feature check for tenants (they don't have plans)
    // We'll assume if they have a tenant record, we check the landlord's plan if needed
    // But for now, we'll keep it simple: only check features for landlords (who are owners)
    const { data: tenantCheck } = await supabase.from('tenants').select('id').eq('user_id', userId).maybeSingle();

    if (!tenantCheck) {
        const { allowed, planId } = await checkFeatureAccess(userId, 'maintenance', req.method);
        if (!allowed) {
            return res.status(403).json({
                error: 'Feature Locked',
                message: `Maintenance requests are locked for your ${planId} plan. Please upgrade to access this feature.`,
                code: 'FEATURE_LOCKED'
            });
        }
    }

    const cacheKey = cacheService.generateKey('maintenance', { userId });

    try {
        const cachedData = await cacheService.get(cacheKey);
        if (cachedData) {
            return res.json(cachedData);
        }

        let query = supabase
            .from('maintenance_requests')
            .select('*')
            .order('created_at', { ascending: false });

        if (tenantCheck) {
            query = query.eq('tenant_id', tenantCheck.id);
        } else {
            query = query.eq('owner_id', userId);
        }

        const { data, error } = await query;

        if (error && !error.message.includes('Could not find the table')) {
            throw error;
        }

        if (data && data.length > 0) {
            const propertyIds = [...new Set(data.map(r => r.property_id).filter(Boolean))];
            const tenantIds = [...new Set(data.map(r => r.tenant_id).filter(Boolean))];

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

            const enriched = data.map(request => ({
                ...request,
                property: propertiesMap.get(request.property_id) || null,
                tenant: tenantsMap.get(request.tenant_id) || null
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

router.post('/', async (req, res) => {
    const { requestData, userId: providedUserId } = req.body;
    const authUserId = req.user.id;

    // Determine owner_id: it's either provided (from tenant portal) or the auth user
    const ownerId = providedUserId || authUserId;
    try {
        const { property, tenant, ...cleanedData } = requestData;
        if (cleanedData.property_id === '') cleanedData.property_id = null;
        if (cleanedData.tenant_id === '') cleanedData.tenant_id = null;
        if (cleanedData.vendor_id === '') cleanedData.vendor_id = null;
        if (cleanedData.estimated_cost === '') cleanedData.estimated_cost = null;
        if (cleanedData.actual_cost === '') cleanedData.actual_cost = null;
        if (cleanedData.scheduled_date === '') cleanedData.scheduled_date = null;
        if (cleanedData.completed_date === '') cleanedData.completed_date = null;

        const adminSupabase = createAdminClient();
        const { data, error } = await adminSupabase
            .from('maintenance_requests')
            .insert([{ ...cleanedData, owner_id: ownerId }])
            .select('*');

        if (error) throw error;

        let result = data[0];
        if (result) {
            const [propertyData, tenantData] = await Promise.all([
                result.property_id
                    ? supabase.from('properties').select('*').eq('id', result.property_id).single()
                    : { data: null },
                result.tenant_id
                    ? supabase.from('tenants').select('*').eq('id', result.tenant_id).single()
                    : { data: null }
            ]);

            result = {
                ...result,
                property: propertyData.data,
                tenant: tenantData.data
            };
        }

        // Invalidate cache
        await cacheService.invalidatePattern('maintenance:*');
        await cacheService.invalidatePattern('tenant_dashboard:*');

        const io = req.app.get('io');
        if (io) {
            io.emit('new_maintenance', result);
        }

        res.json({ result, cleanedData });
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.put('/:id', async (req, res) => {
    const { id } = req.params;
    const { requestData } = req.body;
    try {
        const { property, tenant, ...cleanedData } = requestData;
        if (cleanedData.property_id === '') cleanedData.property_id = null;
        if (cleanedData.tenant_id === '') cleanedData.tenant_id = null;
        if (cleanedData.vendor_id === '') cleanedData.vendor_id = null;
        if (cleanedData.estimated_cost === '') cleanedData.estimated_cost = null;
        if (cleanedData.actual_cost === '') cleanedData.actual_cost = null;
        if (cleanedData.scheduled_date === '') cleanedData.scheduled_date = null;
        if (cleanedData.completed_date === '') cleanedData.completed_date = null;

        const adminSupabase = createAdminClient();

        // Check if user is owner or authorized tenant
        const { data: requestCheck } = await adminSupabase
            .from('maintenance_requests')
            .select('owner_id, tenant_id, tenants(user_id)')
            .eq('id', id)
            .single();

        const isOwner = requestCheck?.owner_id === req.user.id;
        const isAuthorizedTenant = requestCheck?.tenants?.user_id === req.user.id;

        if (!isOwner && !isAuthorizedTenant) {
            return res.status(403).json({ error: 'Unauthorized to update this request' });
        }

        const { data, error } = await adminSupabase
            .from('maintenance_requests')
            .update(cleanedData)
            .eq('id', id)
            .select('*');

        if (error) throw error;

        let result = data[0];
        if (result) {
            const [propertyData, tenantData] = await Promise.all([
                result.property_id
                    ? supabase.from('properties').select('*').eq('id', result.property_id).single()
                    : { data: null },
                result.tenant_id
                    ? supabase.from('tenants').select('*').eq('id', result.tenant_id).single()
                    : { data: null }
            ]);

            result = {
                ...result,
                property: propertyData.data,
                tenant: tenantData.data
            };
        }

        // Invalidate cache
        await cacheService.invalidatePattern('maintenance:*');
        await cacheService.invalidatePattern('tenant_dashboard:*');
        await cacheService.delete(`maintenance:${id}`);

        const io = req.app.get('io');
        if (io) {
            io.emit('update_maintenance', result);
        }

        res.json({ result, cleanedData });
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.patch('/:id/status', async (req, res) => {
    const { id } = req.params;
    const { status } = req.body;
    try {
        const updateData = { status };
        if (status === 'completed') {
            updateData.completed_date = new Date().toISOString().split('T')[0];
        }

        const adminSupabase = createAdminClient();

        // Check if user is owner or authorized tenant
        const { data: requestCheck } = await adminSupabase
            .from('maintenance_requests')
            .select('owner_id, tenant_id, tenants(user_id)')
            .eq('id', id)
            .single();

        const isOwner = requestCheck?.owner_id === req.user.id;
        const isAuthorizedTenant = requestCheck?.tenants?.user_id === req.user.id;

        if (!isOwner && !isAuthorizedTenant) {
            return res.status(403).json({ error: 'Unauthorized to update status' });
        }

        const { data, error } = await adminSupabase
            .from('maintenance_requests')
            .update(updateData)
            .eq('id', id)
            .select('*');

        if (error) throw error;

        let result = data[0];
        if (result) {
            const [propertyData, tenantData] = await Promise.all([
                result.property_id
                    ? supabase.from('properties').select('*').eq('id', result.property_id).single()
                    : { data: null },
                result.tenant_id
                    ? supabase.from('tenants').select('*').eq('id', result.tenant_id).single()
                    : { data: null }
            ]);

            result = {
                ...result,
                property: propertyData.data,
                tenant: tenantData.data
            };
        }

        // Invalidate cache
        await cacheService.invalidatePattern('maintenance:*');
        await cacheService.invalidatePattern('tenant_dashboard:*');
        await cacheService.delete(`maintenance:${id}`);

        const io = req.app.get('io');
        if (io) {
            io.emit('update_maintenance', result);
        }

        res.json(result);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.delete('/:id', async (req, res) => {
    const { id } = req.params;
    try {
        const adminSupabase = createAdminClient();

        // Check authorization
        const { data: requestCheck } = await adminSupabase
            .from('maintenance_requests')
            .select('owner_id, tenant_id, tenants(user_id)')
            .eq('id', id)
            .single();

        const isOwner = requestCheck?.owner_id === req.user.id;
        const isAuthorizedTenant = requestCheck?.tenants?.user_id === req.user.id;

        if (!isOwner && !isAuthorizedTenant) {
            return res.status(403).json({ error: 'Unauthorized to delete this request' });
        }

        const { error } = await adminSupabase
            .from('maintenance_requests')
            .delete()
            .eq('id', id);

        if (error) throw error;

        // Invalidate cache
        await cacheService.invalidatePattern('maintenance:*');
        await cacheService.invalidatePattern('tenant_dashboard:*');
        await cacheService.delete(`maintenance:${id}`);

        res.json({ id, message: 'Deleted successfully' });
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

module.exports = router;
