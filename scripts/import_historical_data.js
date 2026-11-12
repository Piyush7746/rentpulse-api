const path = require('path');
const fs = require('fs');
const { createClient } = require('@supabase/supabase-js');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

// Usage: node scripts/import_historical_data.js <owner-id> <property-id> <data.json>
// data.json: [{ "tenant": "Name", "amount": 1000, "date": "YYYY-MM-DD", "method": "bank_transfer" }, ...]
const [OWNER_ID, PROPERTY_ID, DATA_FILE] = process.argv.slice(2);
if (!OWNER_ID || !PROPERTY_ID || !DATA_FILE) {
    console.error('Usage: node scripts/import_historical_data.js <owner-id> <property-id> <data.json>');
    process.exit(1);
}

const supabase = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

const rawData = JSON.parse(fs.readFileSync(path.resolve(DATA_FILE), 'utf8'));

async function importData() {
    // 1. Get existing tenants
    const { data: existingTenants } = await supabase.from('tenants').select('*').eq('owner_id', OWNER_ID);

    const tenantMap = {};
    existingTenants.forEach(t => {
        tenantMap[t.name.toLowerCase()] = t.id;
    });


    // 2. Identify missing tenants
    const uniqueTenantNames = [...new Set(rawData.map(d => d.tenant))];
    for (const name of uniqueTenantNames) {
        if (!tenantMap[name.toLowerCase()]) {
            console.log(`Creating tenant: ${name}`);
            const { data: newTenant, error } = await supabase.from('tenants').insert([{
                name: name,
                email: `${name.toLowerCase().replace(/\s+/g, '')}@example.com`,
                owner_id: OWNER_ID,
                invitation_status: 'pending'
            }]).select().single();

            if (error) console.error(`Error creating tenant ${name}:`, error);
            else tenantMap[name.toLowerCase()] = newTenant.id;
        }
    }

    // 3. Ensure leases exist for all tenants
    const leaseMap = {};
    for (const name of uniqueTenantNames) {
        const tenantId = tenantMap[name.toLowerCase()];
        const { data: existingLease } = await supabase.from('leases')
            .select('id')
            .eq('tenant_id', tenantId)
            .eq('property_id', PROPERTY_ID)
            .limit(1)
            .single();

        if (existingLease) {
            leaseMap[tenantId] = existingLease.id;
        } else {
            console.log(`Creating lease for tenantId: ${tenantId}`);
            const { data: newLease, error } = await supabase.from('leases').insert([{
                tenant_id: tenantId,
                property_id: PROPERTY_ID,
                owner_id: OWNER_ID,
                start_date: '2024-01-01',
                end_date: '2026-12-31',
                monthly_rent: 0, // Placeholder
                status: 'active',
                signing_status: 'fully_signed'
            }]).select().single();

            if (error) console.error(`Error creating lease for ${tenantId}:`, error);
            else leaseMap[tenantId] = newLease.id;
        }
    }

    // 4. Insert payments
    console.log(`Inserting ${rawData.length} payments...`);
    const paymentsToInsert = rawData.map(d => {
        const tenantId = tenantMap[d.tenant.toLowerCase()];
        return {
            owner_id: OWNER_ID,
            tenant_id: tenantId,
            lease_id: leaseMap[tenantId],
            amount: d.amount,
            due_date: d.date,
            paid_date: d.date,
            status: 'paid',
            payment_method: d.method
        };
    });

    const { error: insertError } = await supabase.from('payments').insert(paymentsToInsert);
    if (insertError) console.error('Error inserting payments:', insertError);
    else console.log('Successfully imported historical data!');
}

importData();
