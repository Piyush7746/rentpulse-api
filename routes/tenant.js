const express = require('express');
const router = express.Router();
const { createAdminClient } = require('../lib/supabase');
const { cacheService } = require('../lib/cache');

router.get('/dashboard', async (req, res) => {
    const userId = req.user.id;
    const email = req.user.email;
    const cacheKey = cacheService.generateKey('tenant_dashboard', { userId, email });

    try {
        const cachedData = await cacheService.get(cacheKey);
        if (cachedData) {
            return res.json(cachedData);
        }

        const adminSupabase = createAdminClient();

        // 1. Fetch Tenant Profile
        let { data: tenant, error: tenantError } = await adminSupabase
            .from('tenants')
            .select('*')
            .eq('user_id', userId)
            .maybeSingle();

        if (!tenant && email) {
            // Try to find tenant by email and link it
            const { data: emailTenant, error: emailError } = await adminSupabase
                .from('tenants')
                .select('*')
                .ilike('email', email.trim())
                .maybeSingle();

            if (!emailError && emailTenant) {
                // Check if already linked to another user?? 
                if (!emailTenant.user_id || emailTenant.user_id === userId) {
                    // Update the tenant with the user_id
                    const { data: updatedTenant, error: updateError } = await adminSupabase
                        .from('tenants')
                        .update({ user_id: userId })
                        .eq('id', emailTenant.id)
                        .select()
                        .single();

                    if (!updateError) {
                        tenant = updatedTenant;
                    }
                }
            }
        }

        if (!tenant) {
            return res.json({ tenant: null });
        }

        // 2. Fetch Active Leases
        const { data: leasesData, error: leasesError } = await adminSupabase
            .from('leases')
            .select('*, property:properties(*)')
            .eq('tenant_id', tenant.id)
            .eq('status', 'active');

        if (leasesError) throw leasesError;

        // 3. Fetch Payments
        const { data: paymentsData, error: paymentsError } = await adminSupabase
            .from('payments')
            .select('*')
            .eq('tenant_id', tenant.id)
            .order('due_date', { ascending: false })
            .limit(50);

        if (paymentsError) throw paymentsError;

        // 4. Fetch Maintenance Requests
        const { data: maintenanceData, error: maintenanceError } = await adminSupabase
            .from('maintenance_requests')
            .select('*, property:properties(*)')
            .eq('tenant_id', tenant.id)
            .order('created_at', { ascending: false });

        if (maintenanceError) throw maintenanceError;

        // 5. Fetch Documents (Shared by Landlord)
        const { data: docsData, error: docsError } = await adminSupabase
            .from('documents')
            .select('*')
            .eq('tenant_id', tenant.id)
            .order('created_at', { ascending: false });

        const responseData = {
            tenant,
            leases: leasesData || [],
            payments: paymentsData || [],
            maintenanceRequests: maintenanceData || [],
            documents: docsData || []
        };

        await cacheService.set(cacheKey, responseData);
        res.json(responseData);

    } catch (error) {
        console.error('Error fetching tenant dashboard:', error);
        res.status(400).json({ error: error.message });
    }
});

module.exports = router;
