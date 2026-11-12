/**
 * One-time script to update existing lease agreement document names
 * to the new format: [TenantName]_[PropertyTitle]
 * 
 * Run with: node scripts/update_document_names.js
 */

require('dotenv').config();
const { supabase } = require('../lib/supabase');

async function updateDocumentNames() {
    console.log('🔄 Fetching all lease agreement documents...');

    // Fetch all lease agreement documents
    const { data: documents, error: fetchError } = await supabase
        .from('documents')
        .select('id, name, lease_id, property_id, tenant_id')
        .eq('type', 'lease_agreement');

    if (fetchError) {
        console.error('❌ Error fetching documents:', fetchError.message);
        return;
    }

    if (!documents || documents.length === 0) {
        console.log('ℹ️ No lease agreement documents found.');
        return;
    }

    console.log(`📄 Found ${documents.length} lease agreement document(s).`);

    let updatedCount = 0;
    let skippedCount = 0;

    for (const doc of documents) {
        // We re-process everything that is a lease_agreement to be sure

        let newName = doc.name;

        // Fetch property and tenant details
        const [propRes, tenantRes] = await Promise.all([
            doc.property_id
                ? supabase.from('properties').select('title').eq('id', doc.property_id).single()
                : { data: null },
            doc.tenant_id
                ? supabase.from('tenants').select('name').eq('id', doc.tenant_id).single()
                : { data: null }
        ]);

        const propTitle = propRes.data?.title;
        const tenantName = tenantRes.data?.name;

        if (propTitle && tenantName) {
            newName = `${tenantName}_${propTitle}`;
        } else if (propTitle) {
            newName = `${propTitle}_Lease`;
        } else if (tenantName) {
            newName = `${tenantName}_Lease`;
        }

        if (newName === doc.name) {
            console.log(`⏭️ Skipping "${doc.name}" - no change needed`);
            skippedCount++;
            continue;
        }

        // Update the document name
        const { error: updateError } = await supabase
            .from('documents')
            .update({ name: newName })
            .eq('id', doc.id);

        if (updateError) {
            console.error(`❌ Failed to update doc ${doc.id}:`, updateError.message);
        } else {
            console.log(`✅ Updated: "${doc.name}" → "${newName}"`);
            updatedCount++;
        }
    }

    // Clear caches
    console.log('\n🧹 Clearing Redis caches...');
    try {
        const { redis } = require('../lib/redis');
        const patterns = ['documents:*', 'document:*', 'leases:*', 'lease:*'];
        for (const pattern of patterns) {
            const keys = await redis.keys(pattern);
            if (keys.length > 0) {
                console.log(`   - Clearing ${pattern} (${keys.length} keys)`);
                await redis.del(...keys);
            }
        }
        await redis.quit();
        console.log('✅ Caches cleared.');
    } catch (e) {
        console.warn('⚠️ Could not clear Redis cache automatically. Please use invalidate_cache script.');
    }

    console.log('\n🎉 Done!');
    console.log(`   Updated: ${updatedCount}`);
    console.log(`   Skipped: ${skippedCount}`);
}

updateDocumentNames().catch(console.error);
