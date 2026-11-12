const express = require('express');
const router = express.Router();
const { supabase } = require('../lib/supabase');
const { cacheService } = require('../lib/cache');

router.get('/', async (req, res) => {
    const userId = req.user.id;
    const cacheKey = cacheService.generateKey('applications', { userId });

    try {
        const cachedData = await cacheService.get(cacheKey);
        if (cachedData) {
            return res.json(cachedData);
        }

        const { data, error } = await supabase
            .from('applications')
            .select(`
        *,
        property:properties(title, address, owner_id)
      `)
            .eq('landlord_id', userId)
            .order('created_at', { ascending: false });

        if (error) throw error;

        const responseData = data || [];
        await cacheService.set(cacheKey, responseData);
        res.json(responseData);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.post('/', async (req, res) => {
    const { applicationData } = req.body;
    try {
        const { data, error } = await supabase
            .from('applications')
            .insert([applicationData])
            .select()
            .single();

        if (error) throw error;

        // Invalidate cache
        await cacheService.invalidatePattern('applications:*');

        res.json(data);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.post('/public', async (req, res) => {
    const { applicationData } = req.body;
    try {
        // No .select() here to avoid RLS "SELECT" policy requirement for anon users
        const { error } = await supabase
            .from('applications')
            .insert([applicationData]);

        if (error) throw error;

        // Invalidate cache
        await cacheService.invalidatePattern('applications:*');

        res.json({ success: true });
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.patch('/:id/status', async (req, res) => {
    const { id } = req.params;
    const { status } = req.body;
    try {
        const { data, error } = await supabase
            .from('applications')
            .update({ status })
            .eq('id', id)
            .eq('landlord_id', req.user.id)
            .select()
            .single();

        if (error) throw error;

        // Invalidate cache
        await cacheService.invalidatePattern('applications:*');
        await cacheService.delete(`application:${id}`);

        res.json(data);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.get('/:id', async (req, res) => {
    const { id } = req.params;
    const cacheKey = `application:${id}`;

    try {
        const cachedData = await cacheService.get(cacheKey);
        if (cachedData) {
            return res.json(cachedData);
        }

        const { data, error } = await supabase
            .from('applications')
            .select('*')
            .eq('id', id)
            .eq('landlord_id', req.user.id)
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
            .from('applications')
            .delete()
            .eq('id', id)
            .eq('landlord_id', req.user.id);

        if (error) throw error;

        // Invalidate cache
        await cacheService.invalidatePattern('applications:*');
        await cacheService.delete(`application:${id}`);

        res.json(id);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

module.exports = router;
