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
 * Sends an SMS message using Twilio
 * @param {string} to - The recipient's phone number
 * @param {string} body - The text message body
 * @returns {Promise<Object>} - Object with { success, messageId, error }
 */
const sendSMS = async (to, body) => {
    if (!client) {
        return { success: false, error: 'Twilio client not initialized' };
    }

    try {
        console.log(`[SMS Service] Sending message to ${to}...`);
        
        // Ensure the phone number starts with a '+' and country code if needed
        // For North America, assume +1 if exactly 10 digits
        let formattedTo = to.replace(/\\D/g, ''); // strip non-digits
        if (formattedTo.length === 10) {
            formattedTo = '+1' + formattedTo;
        } else if (formattedTo.length > 10 && !to.startsWith('+')) {
            formattedTo = '+' + formattedTo;
        } else {
            formattedTo = to; // fallback
        }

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
    sendSMS
};
