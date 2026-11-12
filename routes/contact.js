const express = require('express');
const router = express.Router();
const { supabase } = require('../lib/supabase');

// Submit contact form
router.post('/', async (req, res) => {
    const { name, email, subject, message } = req.body;

    try {
        const { error } = await supabase
            .from('contact_submissions')
            .insert([{ name, email, subject, message }]);

        if (error) throw error;

        res.json({ success: true, message: 'Message sent successfully' });
    } catch (error) {
        console.error('Contact submission error:', error);
        res.status(400).json({ error: error.message });
    }
});

module.exports = router;
