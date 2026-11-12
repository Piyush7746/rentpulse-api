const express = require('express');
const router = express.Router();
const { createAdminClient } = require('../lib/supabase');

// POST /api/suggestions
router.post('/', async (req, res) => {
    const { content } = req.body;
    const userId = req.user?.id; // Use verified ID from middleware

    if (!content) {
        return res.status(400).json({ error: 'Content is required' });
    }

    try {
        const admin = createAdminClient();
        const { data, error } = await admin
            .from('suggestions')
            .insert([{
                user_id: userId,
                content,
                status: 'pending'
            }])
            .select()
            .single();

        if (error) throw error;

        res.json(data);
    } catch (error) {
        console.error('Error submitting suggestion:', error);
        res.status(500).json({ error: error.message, details: error });
    }
});

module.exports = router;
