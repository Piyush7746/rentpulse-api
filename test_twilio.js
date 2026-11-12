require('dotenv').config();
const { sendSMS } = require('./lib/sms');

// Usage: node test_twilio.js <phone-number>
async function test() {
    const phone = process.argv[2];
    if (!phone) {
        console.error('Usage: node test_twilio.js <phone-number>');
        process.exit(1);
    }
    console.log("Starting Twilio SMS test...");
    const response = await sendSMS(phone, 'Test message from Twilio integration! Your turn to clean the common area.');
    console.log("Twilio test completed:", response);
}

test();
