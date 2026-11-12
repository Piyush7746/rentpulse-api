const express = require('express');
const router = express.Router();
const { supabase } = require('../lib/supabase');
const { cacheService } = require('../lib/cache');
const { checkFeatureAccess } = require('../lib/limits');

router.get('/', async (req, res) => {
    const { page = 1, limit = 20, sortBy = 'due_date', sortOrder = 'desc', tenantId, propertyId } = req.query;
    const userId = req.user.id;

    // Check Feature Access
    const { allowed, planId } = await checkFeatureAccess(userId, 'payments', req.method);
    if (!allowed) {
        return res.status(403).json({
            error: 'Feature Locked',
            message: `Payments are locked for your ${planId} plan. Please upgrade to access this feature.`,
            code: 'FEATURE_LOCKED'
        });
    }

    const cacheKey = cacheService.generateKey('payments', { userId, page, limit, sortBy, sortOrder, tenantId, propertyId });

    try {
        const cachedData = await cacheService.get(cacheKey);
        if (cachedData) {
            return res.json(cachedData);
        }

        const from = (page - 1) * limit;
        const to = from + limit - 1;

        let query = supabase
            .from('payments')
            .select(`
        *,
        tenant:tenants(*),
        lease:leases!inner(
          *,
          property:properties(*)
        )
      `, { count: 'exact' })
            .eq('owner_id', userId);

        if (tenantId) {
            query = query.eq('tenant_id', tenantId);
        }

        if (propertyId) {
            query = query.eq('lease.property_id', propertyId);
        }

        query = query.range(from, to);

        // Apply dynamic sorting
        if (sortBy === 'tenant') {
            query = query.order('tenants(name)', { ascending: sortOrder === 'asc' });
        } else if (sortBy === 'property') {
            query = query.order('leases(properties(title))', { ascending: sortOrder === 'asc' });
        } else {
            query = query.order(sortBy, { ascending: sortOrder === 'asc' });
        }

        const { data, count, error } = await query;

        if (error && !error.message.includes('Could not find the table')) {
            throw error;
        }

        // Calculate total paid across all records (for header stats)
        const { data: allPaid, error: sumError } = await supabase
            .from('payments')
            .select('amount')
            .eq('owner_id', userId)
            .eq('status', 'paid');

        const totalPaidAmount = allPaid?.reduce((sum, p) => sum + (Number(p.amount) || 0), 0) || 0;

        // Calculate property-wise breakdown
        const { data: propertyBreakdown, error: breakdownError } = await supabase
            .from('payments')
            .select(`
                amount,
                lease:leases(
                    property:properties(id, title, street_address)
                )
            `)
            .eq('owner_id', userId)
            .eq('status', 'paid');

        console.log('🔍 Property Breakdown Debug:');
        console.log('  - Total payments fetched:', propertyBreakdown?.length);
        console.log('  - Breakdown error:', breakdownError);
        console.log('  - Sample payment:', propertyBreakdown?.[0]);

        // Aggregate by property
        const propertyTotals = {};
        propertyBreakdown?.forEach(payment => {
            const property = payment.lease?.property;
            console.log('  - Processing payment:', { amount: payment.amount, hasLease: !!payment.lease, hasProperty: !!property });
            if (property) {
                const key = property.id;
                if (!propertyTotals[key]) {
                    propertyTotals[key] = {
                        property_id: property.id,
                        property_title: property.title || property.street_address || 'Unknown Property',
                        total_amount: 0,
                        payment_count: 0
                    };
                }
                propertyTotals[key].total_amount += Number(payment.amount) || 0;
                propertyTotals[key].payment_count += 1;
            }
        });

        const propertyBreakdownArray = Object.values(propertyTotals)
            .sort((a, b) => b.total_amount - a.total_amount); // Sort by highest amount

        console.log('  - Final property breakdown:', propertyBreakdownArray);

        const responseData = {
            items: data || [],
            count: count || 0,
            totalPaidAmount,
            propertyBreakdown: propertyBreakdownArray,
            page: parseInt(page),
            limit: parseInt(limit),
            totalPages: Math.ceil((count || 0) / limit)
        };

        console.log('📦 Response includes propertyBreakdown:', !!responseData.propertyBreakdown, 'with', responseData.propertyBreakdown?.length, 'properties');

        await cacheService.set(cacheKey, responseData);
        res.json(responseData);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.post('/', async (req, res) => {
    const { paymentData } = req.body;
    const userId = req.user.id;
    try {
        const cleanedData = { ...paymentData };
        // Remove read-only and nested relational objects that cause schema errors
        delete cleanedData.tenant;
        delete cleanedData.lease;
        delete cleanedData.id;
        delete cleanedData.owner_id;
        delete cleanedData.created_at;
        delete cleanedData.updated_at;

        if (cleanedData.tenant_id === '') cleanedData.tenant_id = null;
        if (cleanedData.lease_id === '') cleanedData.lease_id = null;
        if (cleanedData.amount === '') cleanedData.amount = null;

        const { data, error } = await supabase
            .from('payments')
            .insert([{ ...cleanedData, owner_id: userId }])
            .select(`
        *,
        tenant:tenants(*),
        lease:leases(
          *,
          property:properties(*)
        )
      `);

        if (error) throw error;

        // Invalidate cache
        await cacheService.invalidatePattern('payments:*');
        await cacheService.invalidatePattern('tax-estimate:*');

        const io = req.app.get('io');
        if (io) {
            io.emit('new_payment', data[0]);
        }

        res.json(data[0]);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.put('/:id', async (req, res) => {
    const { id } = req.params;
    const { paymentData } = req.body;
    try {
        const cleanedData = { ...paymentData };
        // Remove read-only and nested relational objects that cause schema errors
        delete cleanedData.tenant;
        delete cleanedData.lease;
        delete cleanedData.id;
        delete cleanedData.owner_id;
        delete cleanedData.created_at;
        delete cleanedData.updated_at;

        if (cleanedData.tenant_id === '') cleanedData.tenant_id = null;
        if (cleanedData.lease_id === '') cleanedData.lease_id = null;
        if (cleanedData.amount === '') cleanedData.amount = null;

        const { data, error } = await supabase
            .from('payments')
            .update(cleanedData)
            .eq('id', id)
            .eq('owner_id', req.user.id)
            .select(`
        *,
        tenant:tenants(*),
        lease:leases(
          *,
          property:properties(*)
        )
      `);

        if (error) throw error;

        // Invalidate cache
        await cacheService.invalidatePattern('payments:*');
        await cacheService.invalidatePattern('tax-estimate:*');
        await cacheService.delete(`payment:${id}`);

        const io = req.app.get('io');
        if (io) {
            io.emit('update_payment', data[0]);
        }

        res.json(data[0]);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.patch('/:id/paid', async (req, res) => {
    const { id } = req.params;
    try {
        const { data, error } = await supabase
            .from('payments')
            .update({
                status: 'paid',
                paid_date: new Date().toISOString().split('T')[0]
            })
            .eq('id', id)
            .eq('owner_id', req.user.id)
            .select(`
        *,
        tenant:tenants(*),
        lease:leases(
          *,
          property:properties(*)
        )
      `);

        if (error) throw error;

        // Invalidate cache
        await cacheService.invalidatePattern('payments:*');
        await cacheService.invalidatePattern('tax-estimate:*');
        await cacheService.delete(`payment:${id}`);

        const io = req.app.get('io');
        if (io) {
            io.emit('update_payment', data[0]);
        }

        res.json(data[0]);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.get('/:id', async (req, res) => {
    const { id } = req.params;
    const cacheKey = `payment:${id}`;

    try {
        const cachedData = await cacheService.get(cacheKey);
        if (cachedData) {
            return res.json({ ...cachedData, _cached: true });
        }

        const { data, error } = await supabase
            .from('payments')
            .select(`
        *,
        tenant:tenants(*),
        lease:leases(
          *,
          property:properties(*)
        )
      `)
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
            .from('payments')
            .delete()
            .eq('id', id)
            .eq('owner_id', req.user.id);

        if (error) throw error;

        // Invalidate cache
        await cacheService.invalidatePattern('payments:*');
        await cacheService.invalidatePattern('tax-estimate:*');
        await cacheService.delete(`payment:${id}`);

        res.json(id);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

module.exports = router;
