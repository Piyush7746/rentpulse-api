const nodemailer = require('nodemailer');

const BREVO_SMTP_HOST = process.env.BREVO_SMTP_HOST || 'smtp-relay.brevo.com';
const BREVO_SMTP_PORT = process.env.BREVO_SMTP_PORT || 587;
const BREVO_SMTP_USERNAME = process.env.BREVO_SMTP_USERNAME;
const BREVO_SMTP_PASSWORD = process.env.BREVO_SMTP_PASSWORD;
const BREVO_SENDER_EMAIL = process.env.BREVO_SENDER_EMAIL;
const BREVO_SENDER_NAME = process.env.BREVO_SENDER_NAME || 'RentPulse';

// Create a transporter using SMTP transport
const transporter = nodemailer.createTransport({
    host: BREVO_SMTP_HOST,
    port: parseInt(BREVO_SMTP_PORT, 10),
    secure: false, // true for 465, false for other ports like 587
    auth: {
        user: BREVO_SMTP_USERNAME,
        pass: BREVO_SMTP_PASSWORD,
    },
});

/**
 * Sends an email using Brevo's SMTP service.
 * @param {Object} options
 * @param {string} options.to - Recipient email address or SMS carrier email gateway
 * @param {string} options.subject - Email subject line
 * @param {string} options.text - Plain text content
 * @param {string} [options.html] - HTML formatted content
 */
const sendEmail = async ({ to, subject, text, html }) => {
    if (!BREVO_SMTP_USERNAME || !BREVO_SMTP_PASSWORD) {
        console.warn('[MailService] Warning: SMTP credentials are not defined in environment variables. Email will not be sent.');
        return { success: false, error: 'SMTP credentials missing' };
    }

    try {
        console.log(`[MailService] Sending email via SMTP to ${to}...`);
        
        const mailOptions = {
            from: `"${BREVO_SENDER_NAME}" <${BREVO_SENDER_EMAIL}>`,
            to: to,
            subject: subject,
            text: text,
        };
        
        if (html) {
            mailOptions.html = html;
        }

        const info = await transporter.sendMail(mailOptions);

        console.log('[MailService] Email sent successfully:', info.messageId);
        return { success: true, messageId: info.messageId };
    } catch (error) {
        console.error('[MailService] Error sending email via SMTP:', error.message);
        return { success: false, error: error.message };
    }
};

module.exports = { sendEmail };
