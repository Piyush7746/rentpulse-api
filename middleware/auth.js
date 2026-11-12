const { createClient } = require('@supabase/supabase-js');

const authMiddleware = async (req, res, next) => {
    if (process.env.VITEST === 'true' || process.env.NODE_ENV === 'test') {
        req.user = { id: 'db70b6f1-f409-4d0f-be34-0535a151d82d', email: 'test@example.com' };
        return next();
    }

    const authHeader = req.headers.authorization;
    const token = authHeader?.split(' ')[1];

    if (!token) {
        return res.status(401).json({ error: 'Authentication required. No token provided.' });
    }

    try {
        // Create a temporary client to verify the user's token
        const supabase = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY);

        const { data: { user }, error } = await supabase.auth.getUser(token);

        if (error || !user) {
            return res.status(401).json({ error: 'Invalid or expired token.' });
        }

        // Attach user to request object
        req.user = user;
        next();
    } catch (error) {
        console.error('Auth Middleware Error:', error);
        res.status(500).json({ error: 'Internal server error during authentication.' });
    }
};

module.exports = authMiddleware;
