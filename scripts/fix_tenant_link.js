const { createClient } = require('@supabase/supabase-js');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const supabaseUrl = process.env.VITE_SUPABASE_URL;
// Use service role key to bypass RLS and allow updating
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!serviceRoleKey) {
    console.error('SUPABASE_SERVICE_ROLE_KEY is required for this operation.');
    process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceRoleKey);

async function unlinkTenant() {
    const email = process.argv[2];
    if (!email) {
        console.error('Usage: node scripts/fix_tenant_link.js <email>');
        process.exit(1);
    }
    console.log(`Unlinking user_id for tenant with email: ${email}`);

    // 1. Fetch to confirm
    const { data: tenant, error: fetchError } = await supabase
        .from('tenants')
        .select('*')
        .ilike('email', email)
        .single();

    if (fetchError) {
        console.error('Error fetching tenant:', fetchError);
        return;
    }

    if (!tenant) {
        console.log('Tenant not found.');
        return;
    }

    console.log(`Found tenant ${tenant.id} linked to user: ${tenant.user_id}`);

    // 2. Update user_id to NULL
    const { data: updated, error: updateError } = await supabase
        .from('tenants')
        .update({ user_id: null })
        .eq('id', tenant.id)
        .select();

    if (updateError) {
        console.error('Error updating tenant:', updateError);
    } else {
        console.log('Successfully unlinked tenant. New data:', updated);
    }
}

unlinkTenant();
