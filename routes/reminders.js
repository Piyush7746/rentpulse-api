const express = require('express');
const router = express.Router();
const supabase = require('../lib/supabase');
const { sendSMS } = require('../lib/sms');
const { getWeek } = require('date-fns');

// Helper to determine the current tenant on duty
const getTenantOnDuty = async () => {
    // Fetch active tenants
    const { data: tenants, error } = await supabase
        .from('tenants')
        .select('*')
        .neq('status', 'past')
        .order('name', { ascending: true });

    if (error) {
        throw new Error(error.message);
    }

    if (!tenants || tenants.length === 0) {
        return null;
    }

    // Use current week number to pick a tenant
    const weekNum = getWeek(new Date());
    const tenantIndex = weekNum % tenants.length;
    
    return tenants[tenantIndex];
};

/**
 * GET /api/reminders/rotation
 * Returns the current tenant on duty for the week
 */
router.get('/rotation', async (req, res) => {
    try {
        const tenant = await getTenantOnDuty();
        
        if (!tenant) {
            return res.json({ success: true, data: null, message: "No active tenants found" });
        }

        res.json({ success: true, data: tenant });
    } catch (error) {
        console.error('[Reminders] Error getting rotation:', error.message);
        res.status(500).json({ success: false, error: error.message });
    }
});

/**
 * POST /api/reminders/send
 * Sends a manual SMS message to a specific phone number
 * Body: { to: "+1234567890", message: "Hello world" }
 */
router.post('/send', async (req, res) => {
    try {
        const { to, message } = req.body;
        
        if (!to || !message) {
            return res.status(400).json({ success: false, error: 'Missing "to" or "message" in request body' });
        }

        const result = await sendSMS(to, message);
        
        if (result.success) {
            res.json({ success: true, messageId: result.messageId });
        } else {
            res.status(500).json({ success: false, error: result.error });
        }
    } catch (error) {
        console.error('[Reminders] Error sending manual SMS:', error.message);
        res.status(500).json({ success: false, error: error.message });
    }
});

module.exports = {
    router,
    getTenantOnDuty
};
