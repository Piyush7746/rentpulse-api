require('dotenv').config();
const { sendEmail } = require('./lib/mail');

// Usage: node test_sms.js <email-to-sms-gateway-address>
async function testSMS() {
    const to = process.argv[2];
    if (!to) {
        console.error('Usage: node test_sms.js <email-to-sms-gateway-address>');
        process.exit(1);
    }
    console.log("Starting SMS test...");
    const response = await sendEmail({
        to,
        subject: '', // No subject
        text: 'Test message: clean common area',
    });
    console.log("Test completed. Result:", response);
}

testSMS();
