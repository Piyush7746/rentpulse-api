const { createClient } = require('@supabase/supabase-js');
require('dotenv').config();

// Global mock override for Vitest to ensure 100% isolation in CJS/ESM hybrid environments
if (process.env.VITEST === 'true' && global.__SUPABASE_MOCK__) {
    module.exports = global.__SUPABASE_MOCK__;
} else {
    const supabaseUrl = process.env.VITE_SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;

    if (!supabaseUrl || !supabaseKey) {
        if (process.env.NODE_ENV !== 'test') {
            console.error('Missing Supabase URL or Key');
        }
    }

    const supabase = createClient(supabaseUrl || 'http://localhost:54321', supabaseKey || 'dummy', {
        auth: {
            autoRefreshToken: false,
            persistSession: false
        }
    });

    const createAdminClient = () => {
        const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
        return createClient(supabaseUrl || 'http://localhost:54321', serviceRoleKey || supabaseKey || 'dummy', {
            auth: {
                autoRefreshToken: false,
                persistSession: false
            }
        });
    };

    module.exports = { supabase, createAdminClient };
}
