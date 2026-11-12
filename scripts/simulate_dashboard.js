const { createClient } = require('@supabase/supabase-js');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!serviceRoleKey) {
    console.error('SUPABASE_SERVICE_ROLE_KEY is required.');
    process.exit(1);
}

const adminSupabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
        autoRefreshToken: false,
        persistSession: false
    }
});

async function simulateDashboard() {
    const email = process.argv[2];
    if (!email) {
        console.error('Usage: node scripts/simulate_dashboard.js <email>');
        process.exit(1);
    }
    console.log(`Getting User ID for email: ${email}`);

    // 1. Get User ID from Auth
    const { data: { users }, error: authError } = await adminSupabase.auth.admin.listUsers();
    if (authError) {
        console.error('Error fetching users:', authError);
        return;
    }

    // Manual find because searchUserByEmail might not be reliable if not verified?
    const user = users.find(u => u.email.toLowerCase() === email.toLowerCase());

    if (!user) {
        console.error('User not found in Auth!');
        return;
    }

    const userId = user.id;
    console.log(`Found Auth User ID: ${userId}`);

    console.log('--- Simulating Tenant Lookup ---');

    // 1. Fetch Tenant Profile
    let { data: tenant, error: tenantError } = await adminSupabase
        .from('tenants')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();

    if (!tenant) {
        console.log('Tenant not found by user_id:', userId);
        console.log('Attempting lookup by email:', email);

        if (email) {
            // Try to find tenant by email and link it
            const { data: emailTenant, error: emailError } = await adminSupabase
                .from('tenants')
                .select('*')
                .ilike('email', email.trim())
                .maybeSingle();

            if (emailError) {
                console.error('Error looking up by email:', emailError);
            } else {
                console.log('Found tenant by email:', emailTenant);
            }

            if (!emailError && emailTenant) {
                console.log('Existing tenant user_id:', emailTenant.user_id);
                console.log('Current request user_id:', userId);

                // Check if already linked to another user?? 
                if (emailTenant.user_id && emailTenant.user_id !== userId) {
                    console.warn('Tenant exists but linked to another user:', emailTenant.user_id);
                } else {
                    console.log('Attempting to link tenant...');
                    // Update the tenant with the user_id
                    const { data: updatedTenant, error: updateError } = await adminSupabase
                        .from('tenants')
                        .update({ user_id: userId })
                        .eq('id', emailTenant.id)
                        .select()
                        .single();

                    if (updateError) {
                        console.error('Error linking tenant:', updateError);
                    } else {
                        console.log('Successfully linked tenant:', updatedTenant);
                        tenant = updatedTenant;
                    }
                }
            } else {
                console.log('No emailTenant found or error.');
            }
        }
    } else {
        console.log('Tenant FOUND by user_id:', tenant);
    }
}

simulateDashboard();
