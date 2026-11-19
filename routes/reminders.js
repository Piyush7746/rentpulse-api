const express = require('express');
const router = express.Router();
const { supabase } = require('../lib/supabase');
const { sendSMS, normalizePhone } = require('../lib/sms');
const { sendEmail } = require('../lib/mail');
const { getWeek } = require('date-fns');

const MAX_MESSAGE_LENGTH = 1600; // Twilio's limit for a single (multi-part) SMS

// Active tenants of one landlord, ordered by name
const getActiveTenants = async (ownerId) => {
    const { data: tenants, error } = await supabase
        .from('tenants')
        .select('*')
        .eq('owner_id', ownerId)
        .neq('status', 'past')
        .order('name', { ascending: true });

    if (error) {
        throw new Error(error.message);
    }
    return tenants || [];
};

// The landlord's tenant whose turn it is this week (rotates by week number)
const getTenantOnDuty = async (ownerId) => {
    if (!ownerId) throw new Error('ownerId is required');
    const tenants = await getActiveTenants(ownerId);
    if (tenants.length === 0) {
        return null;
    }
    const weekNum = getWeek(new Date());
    return tenants[weekNum % tenants.length];
};

/**
 * GET /api/reminders/rotation
 * Returns the logged-in landlord's tenant on duty for the week
 */
router.get('/rotation', async (req, res) => {
    try {
        const tenant = await getTenantOnDuty(req.user.id);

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
 * Sends a reminder by email or SMS. Recipients are limited to the landlord's
 * own tenants (or the landlord's own email, for test sends).
 *
 * Body:
 *   { to, message, subject? }                  email when `to` is an email address
 *   { tenantId, message, channel: 'sms' }      SMS to that tenant's phone
 *   { tenantId, message, channel: 'email' }    email to that tenant
 *   { to: "+1709...", message }                SMS to one of the landlord's tenants
 */
router.post('/send', async (req, res) => {
    try {
        const { to, tenantId, message, subject } = req.body;
        let { channel } = req.body;

        if (!message || typeof message !== 'string' || !message.trim()) {
            return res.status(400).json({ success: false, error: 'Missing "message" in request body' });
        }
        if (message.length > MAX_MESSAGE_LENGTH) {
            return res.status(400).json({ success: false, error: `Message is too long (max ${MAX_MESSAGE_LENGTH} characters)` });
        }
        if (!to && !tenantId) {
            return res.status(400).json({ success: false, error: 'Provide "to" or "tenantId"' });
        }
        if (!channel) channel = to && to.includes('@') ? 'email' : 'sms';
        if (!['email', 'sms'].includes(channel)) {
            return res.status(400).json({ success: false, error: 'channel must be "email" or "sms"' });
        }

        const tenants = await getActiveTenants(req.user.id);
        let tenant = null;
        if (tenantId) {
            tenant = tenants.find(t => t.id === tenantId);
            if (!tenant) {
                return res.status(403).json({ success: false, error: 'You can only message your own active tenants' });
            }
        }

        if (channel === 'sms') {
            const phone = normalizePhone(tenant ? tenant.phone : to);
            if (!phone) {
                return res.status(400).json({ success: false, error: tenant ? `${tenant.name} has no valid phone number` : 'Invalid phone number' });
            }
            if (!tenant) {
                tenant = tenants.find(t => normalizePhone(t.phone) === phone);
                if (!tenant) {
                    return res.status(403).json({ success: false, error: 'You can only text your own active tenants' });
                }
            }
            const result = await sendSMS(phone, message);
            return result.success
                ? res.json({ success: true, channel, messageId: result.messageId })
                : res.status(502).json({ success: false, error: result.error });
        }

        // Email
        const email = (tenant ? tenant.email : to || '').trim().toLowerCase();
        if (!email) {
            return res.status(400).json({ success: false, error: `${tenant?.name || 'Recipient'} has no email address` });
        }
        const isOwnEmail = email === (req.user.email || '').toLowerCase();
        const isTenantEmail = tenants.some(t => (t.email || '').toLowerCase() === email);
        if (!isOwnEmail && !isTenantEmail) {
            return res.status(403).json({ success: false, error: 'You can only email yourself or your own active tenants' });
        }
        const result = await sendEmail({ to: email, subject: subject || 'Reminder', text: message });
        return result.success
            ? res.json({ success: true, channel, messageId: result.messageId })
            : res.status(502).json({ success: false, error: result.error });
    } catch (error) {
        console.error('[Reminders] Error sending reminder:', error.message);
        res.status(500).json({ success: false, error: error.message });
    }
});

module.exports = {
    router,
    getTenantOnDuty,
    getActiveTenants
};
