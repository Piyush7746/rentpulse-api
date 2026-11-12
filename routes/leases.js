const express = require('express');
const router = express.Router();
const multer = require('multer');
const { supabase, createAdminClient } = require('../lib/supabase');
const { cacheService } = require('../lib/cache');

const upload = multer({ storage: multer.memoryStorage() });

router.get('/', async (req, res) => {
    const userId = req.user.id;
    const cacheKey = cacheService.generateKey('leases', { userId });

    try {
        const cachedData = await cacheService.get(cacheKey);
        if (cachedData) {
            return res.json(cachedData);
        }

        const { data, error } = await supabase
            .from('leases')
            .select('*')
            .eq('owner_id', userId)
            .order('created_at', { ascending: false });

        if (error) throw error;

        // Fetch related data
        if (data && data.length > 0) {
            const propertyIds = [...new Set(data.map(l => l.property_id).filter(Boolean))];
            const tenantIds = [...new Set(data.map(l => l.tenant_id).filter(Boolean))];

            const [propertiesData, tenantsData] = await Promise.all([
                propertyIds.length > 0
                    ? supabase.from('properties').select('*').in('id', propertyIds).eq('owner_id', userId)
                    : { data: [] },
                tenantIds.length > 0
                    ? supabase.from('tenants').select('*').in('id', tenantIds).eq('owner_id', userId)
                    : { data: [] }
            ]);

            const propertiesMap = new Map((propertiesData.data || []).map(p => [p.id, p]));
            const tenantsMap = new Map((tenantsData.data || []).map(t => [t.id, t]));

            const enriched = data.map(lease => ({
                ...lease,
                property: propertiesMap.get(lease.property_id) || null,
                tenant: tenantsMap.get(lease.tenant_id) || null
            }));

            await cacheService.set(cacheKey, enriched);
            return res.json(enriched);
        }

        const responseData = data || [];
        await cacheService.set(cacheKey, responseData);
        res.json(responseData);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.get('/:id', async (req, res) => {
    const { id } = req.params;
    const cacheKey = `lease:${id}`;

    try {
        const cachedData = await cacheService.get(cacheKey);
        if (cachedData) {
            return res.json({ ...cachedData, _cached: true });
        }

        const { data, error } = await supabase
            .from('leases')
            .select('*')
            .eq('id', id)
            .eq('owner_id', req.user.id)
            .single();

        if (error) throw error;

        if (data) {
            const [propertyData, tenantData, landlordData] = await Promise.all([
                data.property_id
                    ? supabase.from('properties').select('*').eq('id', data.property_id).single()
                    : { data: null },
                data.tenant_id
                    ? supabase.from('tenants').select('*').eq('id', data.tenant_id).single()
                    : { data: null },
                data.owner_id
                    ? supabase.from('landlords').select('*').eq('id', data.owner_id).single()
                    : { data: null }
            ]);

            const responseData = {
                ...data,
                property: propertyData.data,
                tenant: tenantData.data,
                landlord: landlordData.data
            };

            await cacheService.set(cacheKey, responseData);
            res.json(responseData);
        } else {
            res.json(data);
        }
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.post('/', upload.single('file'), async (req, res) => {
    try {
        const { leaseData: leaseDataStr } = req.body;
        const userId = req.user.id;
        const leaseData = JSON.parse(leaseDataStr);
        const file = req.file;

        const { leaseAgreementFile, id, ...cleanedData } = leaseData; // file is handled separately via multer

        if (cleanedData.property_id === '') cleanedData.property_id = null;
        if (cleanedData.tenant_id === '' || cleanedData.tenant_id === 'pending_new_tenant') cleanedData.tenant_id = null;
        if (cleanedData.monthly_rent === '') cleanedData.monthly_rent = null;
        if (cleanedData.security_deposit === '') cleanedData.security_deposit = null;

        const { data, error } = await supabase
            .from('leases')
            .insert([{ ...cleanedData, owner_id: userId }])
            .select('*');

        if (error) throw error;

        const newLease = data[0];
        let createdDocument = null;

        if (file && newLease) {
            const fileExt = file.originalname.split('.').pop();
            const fileName = `${userId}/${Date.now()}_${Math.random().toString(36).substring(7)}.${fileExt}`;

            const { error: uploadError } = await supabase.storage
                .from('documents')
                .upload(fileName, file.buffer, {
                    contentType: file.mimetype
                });

            if (uploadError) throw uploadError;

            const { data: { publicUrl } } = supabase.storage
                .from('documents')
                .getPublicUrl(fileName);

            let docName = `Lease_${file.originalname}`;
            if (cleanedData.property_id || cleanedData.tenant_id) {
                const [propRes, tenantRes] = await Promise.all([
                    cleanedData.property_id ? supabase.from('properties').select('title, address').eq('id', cleanedData.property_id).single() : { data: null },
                    cleanedData.tenant_id ? supabase.from('tenants').select('name').eq('id', cleanedData.tenant_id).single() : { data: null }
                ]);

                const propTitle = propRes.data?.title || propRes.data?.address;
                const tenantName = tenantRes.data?.name;

                if (propTitle && tenantName) {
                    docName = `${tenantName}_${propTitle}`;
                } else if (propTitle) {
                    docName = `${propTitle}_Lease`;
                } else if (tenantName) {
                    docName = `${tenantName}_Lease`;
                }
            }

            const documentData = {
                name: docName,
                type: 'lease_agreement',
                file_url: publicUrl,
                file_size: file.size,
                mime_type: file.mimetype,
                lease_id: newLease.id,
                property_id: cleanedData.property_id,
                tenant_id: cleanedData.tenant_id,
                owner_id: userId,
                uploaded_by: userId
            };

            const { data: docData, error: insertError } = await supabase.from('documents').insert([documentData]).select();
            if (insertError) throw insertError;
            createdDocument = docData[0];
        }

        // Fetch related data
        let enrichedLease = newLease;
        if (newLease) {
            const [propertyData, tenantData] = await Promise.all([
                newLease.property_id
                    ? supabase.from('properties').select('*').eq('id', newLease.property_id).eq('owner_id', userId).single()
                    : { data: null },
                newLease.tenant_id
                    ? supabase.from('tenants').select('*').eq('id', newLease.tenant_id).eq('owner_id', userId).single()
                    : { data: null }
            ]);

            enrichedLease = {
                ...newLease,
                property: propertyData.data,
                tenant: tenantData.data
            };
        }

        // Invalidate cache
        await cacheService.invalidatePattern('leases:*');
        if (createdDocument) {
            await cacheService.invalidatePattern('documents:*');
        }

        res.json({ lease: enrichedLease, document: createdDocument });
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.put('/:id', upload.single('file'), async (req, res) => {
    const { id } = req.params;
    try {
        const { leaseData: leaseDataStr } = req.body;
        const leaseData = JSON.parse(leaseDataStr);
        const file = req.file;

        const { leaseAgreementFile, property, tenant, properties, tenants, id: _lid, ...cleanedData } = leaseData;

        if (cleanedData.property_id === '') cleanedData.property_id = null;
        if (cleanedData.tenant_id === '' || cleanedData.tenant_id === 'pending_new_tenant') cleanedData.tenant_id = null;
        if (cleanedData.monthly_rent === '') cleanedData.monthly_rent = null;
        if (cleanedData.security_deposit === '') cleanedData.security_deposit = null;

        const { data, error } = await supabase
            .from('leases')
            .update(cleanedData)
            .eq('id', id)
            .eq('owner_id', req.user.id)
            .select('*');

        if (error) throw error;

        const updatedLeaseRaw = data[0];
        let createdDocument = null;

        if (file && updatedLeaseRaw) {
            const fileExt = file.originalname.split('.').pop();
            const fileName = `${updatedLeaseRaw.owner_id}/${Date.now()}_${Math.random().toString(36).substring(7)}.${fileExt}`;

            const { error: uploadError } = await supabase.storage
                .from('documents')
                .upload(fileName, file.buffer, {
                    contentType: file.mimetype
                });

            if (uploadError) throw uploadError;

            const { data: { publicUrl } } = supabase.storage
                .from('documents')
                .getPublicUrl(fileName);

            let docName = `Lease_${file.originalname}`;
            if (updatedLeaseRaw.property_id || updatedLeaseRaw.tenant_id) {
                const [propRes, tenantRes] = await Promise.all([
                    updatedLeaseRaw.property_id ? supabase.from('properties').select('title, address').eq('id', updatedLeaseRaw.property_id).single() : { data: null },
                    updatedLeaseRaw.tenant_id ? supabase.from('tenants').select('name').eq('id', updatedLeaseRaw.tenant_id).single() : { data: null }
                ]);

                const propTitle = propRes.data?.title || propRes.data?.address;
                const tenantName = tenantRes.data?.name;

                if (propTitle && tenantName) {
                    docName = `${tenantName}_${propTitle}`;
                } else if (propTitle) {
                    docName = `${propTitle}_Lease`;
                } else if (tenantName) {
                    docName = `${tenantName}_Lease`;
                }
            }

            const documentData = {
                name: docName,
                type: 'lease_agreement',
                file_url: publicUrl,
                file_size: file.size,
                mime_type: file.mimetype,
                lease_id: updatedLeaseRaw.id,
                property_id: updatedLeaseRaw.property_id,
                tenant_id: updatedLeaseRaw.tenant_id,
                owner_id: updatedLeaseRaw.owner_id,
                uploaded_by: updatedLeaseRaw.owner_id
            };

            const { data: docData, error: insertError } = await supabase.from('documents').insert([documentData]).select();
            if (insertError) throw insertError;
            createdDocument = docData[0];
        }

        let enrichedLease = updatedLeaseRaw;
        if (updatedLeaseRaw) {
            const [propertyData, tenantData] = await Promise.all([
                updatedLeaseRaw.property_id
                    ? supabase.from('properties').select('*').eq('id', updatedLeaseRaw.property_id).eq('owner_id', req.user.id).single()
                    : { data: null },
                updatedLeaseRaw.tenant_id
                    ? supabase.from('tenants').select('*').eq('id', updatedLeaseRaw.tenant_id).eq('owner_id', req.user.id).single()
                    : { data: null }
            ]);

            enrichedLease = {
                ...updatedLeaseRaw,
                property: propertyData.data,
                tenant: tenantData.data
            };
        }

        // Invalidate cache
        await cacheService.invalidatePattern('leases:*');
        await cacheService.delete(`lease:${id}`);
        if (createdDocument) {
            await cacheService.invalidatePattern('documents:*');
        }

        res.json({ lease: enrichedLease, document: createdDocument });
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.delete('/:id', async (req, res) => {
    const { id } = req.params;
    try {
        const { data: leaseData } = await supabase
            .from('leases')
            .select('*')
            .eq('id', id)
            .eq('owner_id', req.user.id)
            .single();
        let enrichedLeaseData = leaseData;
        if (leaseData) {
            const [propertyData, tenantData] = await Promise.all([
                leaseData.property_id ? supabase.from('properties').select('*').eq('id', leaseData.property_id).single() : { data: null },
                leaseData.tenant_id ? supabase.from('tenants').select('*').eq('id', leaseData.tenant_id).single() : { data: null }
            ]);
            enrichedLeaseData = { ...leaseData, property: propertyData.data, tenant: tenantData.data };
        }

        const { error } = await supabase
            .from('leases')
            .delete()
            .eq('id', id)
            .eq('owner_id', req.user.id);
        if (error) throw error;

        // Invalidate cache
        await cacheService.invalidatePattern('leases:*');
        await cacheService.delete(`lease:${id}`);
        await cacheService.invalidatePattern('documents:*');

        res.json(enrichedLeaseData);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.post('/finalize-signing', upload.single('file'), async (req, res) => {
    try {
        // file is the PDF blob
        const { leaseId, tenantSignedAt } = req.body;
        const file = req.file;

        // 1. Update lease record
        const { data: updatedLease, error: leaseError } = await supabase
            .from('leases')
            .update({
                signing_status: 'fully_signed',
                status: 'active',
                tenant_signed_at: tenantSignedAt
            })
            .eq('id', leaseId)
            .eq('owner_id', req.user.id)
            .select('*');

        if (leaseError) throw leaseError;
        if (!updatedLease || updatedLease.length === 0) throw new Error('Could not update lease');

        const lease = updatedLease[0];

        // 2. Update PDF
        if (file) {
            const { data: existingDocs, error: docError } = await supabase
                .from('documents')
                .select('*')
                .eq('lease_id', leaseId)
                .eq('type', 'lease_agreement');

            if (docError) throw docError;

            if (existingDocs && existingDocs.length > 0) {
                const doc = existingDocs[0];
                const oldPath = doc.file_url.split('/').pop();
                const baseName = oldPath.replace(/\.pdf$/i, '');
                const newFileName = `${baseName}_signed_${Date.now()}.pdf`;
                const newPath = `${doc.owner_id}/${newFileName}`;

                const { error: uploadError } = await supabase.storage
                    .from('documents')
                    .upload(newPath, file.buffer, { contentType: 'application/pdf' });

                if (uploadError) throw uploadError;

                const { data: { publicUrl } } = supabase.storage.from('documents').getPublicUrl(newPath);

                const { error: updateDocError } = await supabase
                    .from('documents')
                    .update({ file_url: publicUrl, file_size: file.size })
                    .eq('id', doc.id);

                if (updateDocError) throw updateDocError;
            }
        }

        // Invalidate cache
        await cacheService.invalidatePattern('leases:*');
        await cacheService.delete(`lease:${leaseId}`);
        await cacheService.invalidatePattern('documents:*');

        res.json(lease);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.get('/public/:id', async (req, res) => {
    const { id } = req.params;
    try {
        const admin = createAdminClient();
        // Use admin client to bypass RLS for public access
        const { data, error } = await admin
            .from('leases')
            .select('*')
            .eq('id', id)
            .single();

        if (error) throw error;

        // Security: Only allow public access if lease is pending tenant signature
        const validStatuses = ['pending_tenant_signature', 'pending_tenant'];
        if (!validStatuses.includes(data.signing_status)) {
            console.log(`Security Block: Public access denied for lease ${id}. Status: ${data.signing_status}`);
            return res.status(403).json({ error: 'This lease is not available for public review.' });
        }

        if (data) {
            const [propertyData, tenantData, landlordData, docData] = await Promise.all([
                data.property_id
                    ? admin.from('properties').select('*').eq('id', data.property_id).single()
                    : { data: null },
                data.tenant_id
                    ? admin.from('tenants').select('*').eq('id', data.tenant_id).single()
                    : { data: null },
                data.owner_id
                    ? admin.from('landlords').select('*').eq('id', data.owner_id).single()
                    : { data: null },
                admin.from('documents')
                    .select('*')
                    .eq('lease_id', id)
                    .eq('type', 'lease_agreement')
                    .order('created_at', { ascending: false })
                    .limit(1)
                    .maybeSingle()
            ]);

            const responseData = {
                ...data,
                property: propertyData.data,
                tenant: tenantData.data,
                landlord: landlordData.data,
                document: docData.data
            };

            res.json(responseData);
        } else {
            res.status(404).json({ error: 'Lease not found' });
        }
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.post('/public/finalize-signing', upload.single('file'), async (req, res) => {
    try {
        const { leaseId, tenantSignedAt } = req.body;
        const file = req.file;

        const admin = createAdminClient();
        // 1. Fetch lease first to get owner_id and check status
        const { data: currentLease, error: fetchError } = await admin
            .from('leases')
            .select('*')
            .eq('id', leaseId)
            .single();

        if (fetchError || !currentLease) throw new Error('Lease not found');
        const validStatuses = ['pending_tenant_signature', 'pending_tenant'];
        if (!validStatuses.includes(currentLease.signing_status)) {
            throw new Error(`Lease is not in a signable state (Current status: ${currentLease.signing_status})`);
        }

        // 2. Update lease record
        const { data: updatedLease, error: leaseError } = await admin
            .from('leases')
            .update({
                signing_status: 'fully_signed',
                status: 'active',
                tenant_signed_at: tenantSignedAt
            })
            .eq('id', leaseId)
            .select('*');

        if (leaseError) throw leaseError;
        const lease = updatedLease[0];

        // 3. Update PDF
        if (file) {
            const { data: existingDocs, error: docError } = await admin
                .from('documents')
                .select('*')
                .eq('lease_id', leaseId)
                .eq('type', 'lease_agreement');

            if (docError) throw docError;

            if (existingDocs && existingDocs.length > 0) {
                const doc = existingDocs[0];
                const oldPath = doc.file_url.split('/').pop();
                const baseName = oldPath.replace(/\.pdf$/i, '');
                const newFileName = `${baseName}_signed_${Date.now()}.pdf`;
                const newPath = `${doc.owner_id}/${newFileName}`;

                const { error: uploadError } = await admin.storage
                    .from('documents')
                    .upload(newPath, file.buffer, { contentType: 'application/pdf' });

                if (uploadError) throw uploadError;

                const { data: { publicUrl } } = admin.storage.from('documents').getPublicUrl(newPath);

                await admin
                    .from('documents')
                    .update({ file_url: publicUrl, file_size: file.size })
                    .eq('id', doc.id);
            }
        }

        // Invalidate cache
        await cacheService.invalidatePattern('leases:*');
        await cacheService.delete(`lease:${leaseId}`);
        await cacheService.invalidatePattern('documents:*');

        res.json(lease);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

module.exports = router;
