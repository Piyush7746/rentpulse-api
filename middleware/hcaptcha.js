const validateHCaptcha = async (req, res, next) => {
    // Skip captcha for non-POST requests
    if (req.method !== 'POST') return next();

    const token = req.body.captchaToken;
    const secret = process.env.HCAPTCHA_SECRET_KEY;

    if (!secret) {
        console.warn('HCAPTCHA_SECRET_KEY is not defined. Skipping captcha verification.');
        return next();
    }

    if (!token) {
        return res.status(400).json({ error: 'Please complete the hCaptcha verification.' });
    }

    try {
        const params = new URLSearchParams();
        params.append('secret', secret);
        params.append('response', token);

        const response = await fetch('https://hcaptcha.com/siteverify', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: params.toString(),
        });

        const data = await response.json();

        if (data.success) {
            return next();
        } else {
            console.error('hCaptcha verification failed:', data['error-codes']);
            return res.status(400).json({ error: 'hCaptcha verification failed. Please try again.' });
        }
    } catch (error) {
        console.error('hCaptcha server error:', error);
        return res.status(500).json({ error: 'Error verifying hCaptcha.' });
    }
};

module.exports = validateHCaptcha;
