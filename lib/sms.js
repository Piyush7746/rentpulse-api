const twilio = require('twilio');

const accountSid = process.env.TWILIO_ACCOUNT_SID;
const authToken = process.env.TWILIO_AUTH_TOKEN;
const twilioNumber = process.env.TWILIO_PHONE_NUMBER;

let client;
if (accountSid && authToken) {
    client = twilio(accountSid, authToken);
} else {
    console.warn('[SMS Service] Twilio credentials not found in environment variables. SMS sending will be disabled.');
}

/**
 * Normalizes a phone number to E.164 (e.g. "+17095551234").
 * 10 digits are treated as North American (+1). Returns null if unusable.
 * @param {string} phone
 * @returns {string|null}
 */
const normalizePhone = (phone) => {
    if (!phone || typeof phone !== 'string') return null;
    const digits = phone.replace(/\D/g, '');
    if (phone.trim().startsWith('+')) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
    if (digits.length === 10) return `+1${digits}`;
    if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
    return null;
};

const isSmsConfigured = () => Boolean(client && twilioNumber);

/**
 * Sends an SMS message using Twilio
 * @param {string} to - The recipient's phone number
 * @param {string} body - The text message body
 * @returns {Promise<Object>} - Object with { success, messageId, error }
 */
const sendSMS = async (to, body) => {
    if (!isSmsConfigured()) {
        return { success: false, error: 'SMS is not configured (missing Twilio credentials or phone number)' };
    }

    const formattedTo = normalizePhone(to);
    if (!formattedTo) {
        return { success: false, error: `Invalid phone number: ${to}` };
    }

    try {
        console.log(`[SMS Service] Sending message to ${formattedTo}...`);
        const message = await client.messages.create({
            body: body,
            from: twilioNumber,
            to: formattedTo
        });

        console.log(`[SMS Service] Message sent successfully. SID: ${message.sid}`);
        return { success: true, messageId: message.sid };
    } catch (error) {
        console.error('[SMS Service] Error sending SMS:', error.message);
        return { success: false, error: error.message };
    }
};

module.exports = {
    sendSMS,
    normalizePhone,
    isSmsConfigured
};
