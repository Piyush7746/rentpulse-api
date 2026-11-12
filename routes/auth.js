const express = require('express');
const router = express.Router();
const { createClient } = require('@supabase/supabase-js');
const { supabase: adminSupabase, createAdminClient } = require('../lib/supabase'); // Rename for clarity if needed, though we won't use it for auth actions here
const validateHCaptcha = require('../middleware/hcaptcha');

// Helper to create a fresh client
const createAuthClient = () => {
    return createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, {
        auth: {
            autoRefreshToken: false,
            persistSession: false
        }
    });
};

router.post('/signup', validateHCaptcha, async (req, res) => {
    const { email, password, userType, fullName, terms_agreed, terms_agreed_at, terms_version } = req.body;
    console.log('DEBUG: Signup Request Body:', JSON.stringify(req.body, null, 2)); // Debug log
    try {
        // Check if user exists using Admin Client
        const admin = createAdminClient();
        const { data: existingUsers, error: searchError } = await admin.auth.admin.listUsers();

        if (searchError) throw searchError;

        // Filter locally since listUsers doesn't support generic filtering easily in all versions, 
        // or assumes specific search capabilities. 
        // Note: For large user bases this reads a page. 
        // Better: admin.auth.admin.getUserByEmail(email) (if available in this SDK version)
        // Typically Supabase JS v2 has this.

        // Let's try direct sign up first, but if we really want to block it cleanly:
        // Attempt to fetch user by email first.
        // Actually, for Supabase JS v2:
        // const { data: existingUser } = await admin.from('users').select('*').eq('email', email).single();
        // But users are in auth schema.

        // The robust checking:
        const { data: { users }, error: listError } = await admin.auth.admin.listUsers();
        if (listError) throw listError;

        const userExists = users.find(u => u.email === email);
        if (userExists) {
            // Check if email is confirmed
            if (userExists.email_confirmed_at) {
                // User exists and email is confirmed - they should login
                return res.status(400).json({ error: 'User already exists. Please login instead.' });
            } else {
                // User exists but email not confirmed - resend OTP
                const supabase = createAuthClient();
                const { data, error } = await supabase.auth.signUp({
                    email,
                    password,
                    options: {
                        data: {
                            user_type: userType || 'landlord',
                            name: fullName,
                            full_name: fullName,
                            // Store legal consent metadata (even on resend)
                            terms_agreed: terms_agreed || false,
                            terms_agreed_at: terms_agreed_at || null,
                            terms_version: terms_version || null
                        }
                    }
                });
                if (error) throw error;

                return res.json({
                    ...data,
                    message: 'OTP resent. Please check your email to verify your account.'
                });
            }
        }

        const supabase = createAuthClient();
        const { data, error } = await supabase.auth.signUp({
            email,
            password,
            options: {
                data: {
                    user_type: userType || 'landlord',
                    name: fullName,
                    full_name: fullName,
                    // Store legal consent metadata
                    terms_agreed: terms_agreed || false,
                    terms_agreed_at: terms_agreed_at || null,
                    terms_version: terms_version || null
                }
            }
        });
        if (error) throw error;

        // If "fake success" happens (Identity checking), we can't easily detect it without the admin check above.
        // But since we did the admin check, we are safer.

        res.json(data);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.post('/reset-password', validateHCaptcha, async (req, res) => {
    const { email } = req.body;
    try {
        const supabase = createAuthClient();
        // Use environment variable or default to localhost for development
        const redirectUrl = process.env.FRONTEND_URL || 'http://localhost:5173/auth';

        const { data, error } = await supabase.auth.resetPasswordForEmail(email, {
            redirectTo: redirectUrl,
        });
        if (error) throw error;
        res.json({ message: 'Password reset email sent.', data });
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.post('/signin', validateHCaptcha, async (req, res) => {
    const { email, password } = req.body;

    try {
        // First check if user exists using admin client for better error messaging
        const admin = createAdminClient();
        const { data: { users }, error: listError } = await admin.auth.admin.listUsers();
        if (!listError) {
            const userExists = users.find(u => u.email.toLowerCase() === email.toLowerCase());
            if (!userExists) {
                return res.status(400).json({ error: 'No user found' });
            }
        }

        const supabase = createAuthClient();
        const { data, error } = await supabase.auth.signInWithPassword({
            email,
            password,
        });
        if (error) throw error;
        res.json(data);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.post('/verify-otp', async (req, res) => {
    const { email, token, type } = req.body;
    try {
        const supabase = createAuthClient();
        const { data, error } = await supabase.auth.verifyOtp({
            email,
            token,
            type: type || 'signup',
        });
        if (error) throw error;

        // Create profile only after successful OTP verification
        if (data?.session?.user) {
            const user = data.session.user;
            console.log('Backend Auth Debug - User Metadata:', user.user_metadata);

            const userType = user.user_metadata?.user_type || 'landlord';
            const fullName = user.user_metadata?.full_name || user.user_metadata?.name || user.email.split('@')[0];
            const userId = user.id;
            const userEmail = user.email;

            const admin = createAdminClient();

            // Check if profile exists
            const table = userType === 'tenant' ? 'tenants' : 'landlords';
            const { data: existingProfile } = await admin
                .from(table)
                .select('id')
                .eq('id', userId)
                .single();

            if (!existingProfile) {
                // Create profile
                const { error: insertError } = await admin
                    .from(table)
                    .insert([{
                        id: userId,
                        email: userEmail,
                        name: fullName,
                        created_at: new Date().toISOString()
                    }]);

                if (insertError) {
                    console.error(`Failed to create ${userType} profile:`, insertError);
                    // Don't fail the request, but log it. The user is verified at least.
                }
            }
        }

        res.json(data);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.post('/signout', async (req, res) => {
    // For stateless/proxy auth, the backend can't easily "sign out" a specific user content
    // unless the frontend passes the access token to be invalidated.
    // Calling signOut() on a fresh client does nothing because it has no session.
    // Calling signOut() on the singleton client signs out the LAST user who logged in (Race Condition!).

    // The "correct" way for this API proxy model:
    // 1. Frontend discards the token.
    // 2. We optionally tell Supabase to revoke the token if we had it.

    // Since we are moving to "Independent Backend", simply returning success 
    // and letting frontend clear its state is the safest immediate fix.
    // Real invalidation requires the user's access token.

    // If we want to support global sign out (all devices), we need the user ID and admin rights.
    // But the user complained about unwanted global sign out.

    // SO: We simply acknowledge the request. Frontend handles the "forgetting".

    res.json({ message: 'Signed out successfully' });
});

router.get('/session', async (req, res) => {
    const supabase = createAuthClient();
    const { data, error } = await supabase.auth.getSession();
    if (error) return res.status(400).json({ error: error.message });
    res.json(data);
});

router.post('/otp', async (req, res) => {
    const { email } = req.body;
    try {
        const supabase = createAuthClient();
        const { data, error } = await supabase.auth.signInWithOtp({
            email,
        });
        if (error) throw error;
        res.json(data);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.post('/update-password', async (req, res) => {
    const { password } = req.body;
    const authHeader = req.headers.authorization;
    const token = authHeader?.split(' ')[1];

    console.log('Update Password Request received');
    console.log('Authorization Header:', authHeader ? 'Present' : 'Missing');
    console.log('Token extracted:', token ? (token.substring(0, 5) + '...') : 'Missing');

    try {
        if (!token) throw new Error('Auth session missing!');

        const supabase = createAuthClient();

        // Establish the user session on the server using the token from the UI
        const { error: sessionError } = await supabase.auth.setSession({
            access_token: token,
            refresh_token: token // We don't have refresh token here but for password reset access_token is enough
        });

        if (sessionError) throw sessionError;

        const { data, error } = await supabase.auth.updateUser({
            password: password
        });
        if (error) throw error;
        res.json({ message: 'Password updated successfully.', data });
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

module.exports = router;
