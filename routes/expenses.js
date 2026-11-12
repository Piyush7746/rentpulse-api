const express = require('express');
const router = express.Router();
const { supabase } = require('../lib/supabase');
const { cacheService } = require('../lib/cache');
const { checkFeatureAccess } = require('../lib/limits');

// Get all expenses for a user
router.get('/', async (req, res) => {
    const userId = req.user.id;

    // Check Feature Access
    const { allowed, planId } = await checkFeatureAccess(userId, 'expenses', req.method);
    if (!allowed) {
        return res.status(403).json({
            error: 'Feature Locked',
            message: `Expenses are locked for your ${planId} plan. Please upgrade to access this feature.`,
            code: 'FEATURE_LOCKED'
        });
    }

    const cacheKey = cacheService.generateKey('expenses', { userId });

    try {
        const cachedData = await cacheService.get(cacheKey);
        if (cachedData) {
            return res.json(cachedData);
        }

        const { data, error } = await supabase
            .from('expenses')
            .select(`
                *,
                property:properties(title)
            `)
            .eq('owner_id', userId)
            .order('date', { ascending: false });

        if (error) throw error;

        const responseData = data || [];
        await cacheService.set(cacheKey, responseData);
        res.json(responseData);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

// Create a new expense
router.post('/', async (req, res) => {
    const { expenseData } = req.body;
    const userId = req.user.id;
    try {
        const { data, error } = await supabase
            .from('expenses')
            .insert([{ ...expenseData, owner_id: userId }])
            .select(`
                *,
                property:properties(title)
            `);

        if (error) throw error;

        // Invalidate cache
        await cacheService.invalidatePattern('expenses:*');
        await cacheService.invalidatePattern('tax-estimate:*');

        res.json(data[0]);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

// Update an expense
router.put('/:id', async (req, res) => {
    const { id } = req.params;
    const { expenseData } = req.body;
    try {
        const { data, error } = await supabase
            .from('expenses')
            .update(expenseData)
            .eq('id', id)
            .eq('owner_id', req.user.id)
            .select(`
                *,
                property:properties(title)
            `);

        if (error) throw error;

        // Invalidate cache
        await cacheService.invalidatePattern('expenses:*');
        await cacheService.invalidatePattern('tax-estimate:*');
        await cacheService.delete(`expense:${id}`);

        res.json(data[0]);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

// Delete an expense
router.delete('/:id', async (req, res) => {
    const { id } = req.params;
    try {
        const { error } = await supabase
            .from('expenses')
            .delete()
            .eq('id', id)
            .eq('owner_id', req.user.id);

        if (error) throw error;

        // Invalidate cache
        await cacheService.invalidatePattern('expenses:*');
        await cacheService.invalidatePattern('tax-estimate:*');
        await cacheService.delete(`expense:${id}`);

        res.json({ id });
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

module.exports = router;
