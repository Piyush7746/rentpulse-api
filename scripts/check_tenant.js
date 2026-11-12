const { createClient } = require('@supabase/supabase-js');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY;
// Use service role key if available for checking RLS policies, otherwise anon
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

console.log('Supabase URL:', supabaseUrl);
// console.log('Supabase Key:', supabaseKey);

const supabase = createClient(supabaseUrl, serviceRoleKey || supabaseKey);

async function checkTenant() {
    const email = process.argv[2];
    if (!email) {
        console.error('Usage: node scripts/check_tenant.js <email>');
        process.exit(1);
    }
    console.log(`Checking for tenant with email: ${email}`);

    const { data, error } = await supabase
        .from('tenants')
        .select('*')
        .ilike('email', email); // Use ilike for case-insensitive check

    if (error) {
        console.error('Error fetching tenant:', error);
    } else {
        console.log('Tenant Data:', data);
        if (data.length === 0) {
            console.log('No tenant found with this email.');
        } else {
            console.log(`Found ${data.length} tenant(s).`);
            data.forEach(t => console.log(`- ID: ${t.id}, Email: ${t.email}, Name: ${t.name}`));
        }
    }
}

checkTenant();
