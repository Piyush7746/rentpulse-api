/**
 * Rent Payment Routes - Tenant Rent Payment via Stripe Checkout
 */
const express = require('express');
const router = express.Router();
const { stripe } = require('../lib/stripe');
const { createAdminClient } = require('../lib/supabase');
const { cacheService } = require('../lib/cache');

/**
 * POST /api/rent-payment/create-session
 * Creates a Stripe Checkout session for tenant rent payment
 */
router.post('/create-session', async (req, res) => {
    const { payment_id, adhoc_data, return_url } = req.body;
    const userId = req.user.id;
    const userEmail = req.user.email;

    try {
        const adminSupabase = createAdminClient();
        let targetPaymentId = payment_id;

        // Verify the tenant exists
        const { data: tenant } = await adminSupabase
            .from('tenants')
            .select('*')
            .eq('user_id', userId)
            .single();

        if (!tenant) {
            return res.status(403).json({ error: 'Unauthorized: Tenant profile not found' });
        }

        // Handle Ad-hoc Payment Creation
        if (!targetPaymentId && adhoc_data) {
            const { amount, type, lease_id, due_date } = adhoc_data;

            if (!amount || !lease_id) {
                return res.status(400).json({ error: 'Amount and Lease ID are required for ad-hoc payments' });
            }

            // Verify lease belongs to tenant
            const { data: lease } = await adminSupabase
                .from('leases')
                .select('*')
                .eq('id', lease_id)
                .eq('tenant_id', tenant.id)
                .single();

            if (!lease) {
                return res.status(403).json({ error: 'Unauthorized: This lease does not belong to you' });
            }

            // Create new payment record
            const { data: newPayment, error: createError } = await adminSupabase
                .from('payments')
                .insert({
                    tenant_id: tenant.id,
                    owner_id: lease.owner_id, // Important for landlord visibility
                    lease_id: lease_id,
                    amount: amount,
                    type: type || 'other',
                    due_date: due_date || new Date().toISOString().split('T')[0],
                    status: 'pending',
                    payment_method: 'stripe'
                })
                .select()
                .single();

            if (createError) throw createError;
            targetPaymentId = newPayment.id;

            // Invalidate tenant dashboard cache so they see the new payment immediately
            await cacheService.invalidatePattern(`tenant_dashboard:*`);
            // Also invalidate landlord payments cache
            await cacheService.invalidatePattern('payments:*');
        }

        if (!targetPaymentId) {
            return res.status(400).json({ error: 'payment_id or adhoc_data is required' });
        }

        // Fetch the payment record with tenant and lease info
        const { data: payment, error: paymentError } = await adminSupabase
            .from('payments')
            .select(`
                *,
                tenant:tenants(*),
                lease:leases(
                    *,
                    property:properties(*)
                )
            `)
            .eq('id', targetPaymentId)
            .single();

        if (paymentError || !payment) {
            return res.status(404).json({ error: 'Payment not found' });
        }

        // Verify the tenant is the one making the payment
        if (tenant.id !== payment.tenant_id) {
            return res.status(403).json({ error: 'Unauthorized: You can only pay your own payments' });
        }

        // Check if payment is already paid
        if (payment.status === 'paid') {
            return res.status(400).json({ error: 'This payment has already been processed' });
        }

        // Calculate amount in cents
        const amountInCents = Math.round(parseFloat(payment.amount) * 100);

        // Build success and cancel URLs
        const baseUrl = return_url || process.env.FRONTEND_URL || 'http://localhost:5173';
        const successUrl = `${baseUrl}/tenant/payment-success?session_id={CHECKOUT_SESSION_ID}&payment_id=${targetPaymentId}`;
        const cancelUrl = `${baseUrl}/tenant/payment-cancel?payment_id=${targetPaymentId}`;

        // Get property info for description
        const propertyTitle = payment.lease?.property?.title || 'Property';
        const dueDate = payment.due_date ? new Date(payment.due_date).toLocaleDateString() : '';

        const formatType = (type) => {
            if (!type) return 'Rent';
            return type.split('_').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
        };

        const paymentTypeDisplay = formatType(payment.type);

        // Create Stripe Checkout Session
        const session = await stripe.checkout.sessions.create({
            payment_method_types: ['card'],
            mode: 'payment',
            customer_email: userEmail,
            line_items: [
                {
                    price_data: {
                        currency: 'usd',
                        product_data: {
                            name: `${paymentTypeDisplay} - ${propertyTitle}`,
                            description: dueDate ? `${paymentTypeDisplay} due: ${dueDate}` : `${paymentTypeDisplay} payment`,
                        },
                        unit_amount: amountInCents,
                    },
                    quantity: 1,
                },
            ],
            metadata: {
                payment_id: targetPaymentId,
                tenant_id: tenant.id,
                type: 'rent_payment'
            },
            success_url: successUrl,
            cancel_url: cancelUrl,
        });

        console.log(`💳 Created Stripe Checkout session ${session.id} for payment ${targetPaymentId}`);

        res.json({
            session_id: session.id,
            checkout_url: session.url
        });

    } catch (error) {
        console.error('Error creating Stripe Checkout session:', error);
        res.status(500).json({ error: error.message || 'Failed to create payment session' });
    }
});

/**
 * GET /api/rent-payment/verify/:sessionId
 * Verifies a completed Stripe Checkout session and returns payment status
 */
router.get('/verify/:sessionId', async (req, res) => {
    const { sessionId } = req.params;

    try {
        const session = await stripe.checkout.sessions.retrieve(sessionId);

        if (session.payment_status === 'paid') {
            res.json({
                success: true,
                payment_id: session.metadata?.payment_id,
                status: 'paid'
            });
        } else {
            res.json({
                success: false,
                status: session.payment_status
            });
        }
    } catch (error) {
        console.error('Error verifying payment session:', error);
        res.status(500).json({ error: error.message });
    }
});

/**
 * DELETE /api/rent-payment/:id
 * Allows a tenant to cancel a pending payment they created
 */
router.delete('/:id', async (req, res) => {
    const { id } = req.params;
    const userId = req.user.id;

    try {
        const adminSupabase = createAdminClient();

        // 1. Verify tenant profile
        const { data: tenant } = await adminSupabase
            .from('tenants')
            .select('id')
            .eq('user_id', userId)
            .single();

        if (!tenant) {
            return res.status(403).json({ error: 'Unauthorized: Tenant profile not found' });
        }

        // 2. Fetch the payment to verify ownership and status
        const { data: payment, error: paymentError } = await adminSupabase
            .from('payments')
            .select('*')
            .eq('id', id)
            .single();

        if (paymentError || !payment) {
            return res.status(404).json({ error: 'Payment not found' });
        }

        // 3. Security checks
        if (payment.tenant_id !== tenant.id) {
            return res.status(403).json({ error: 'Unauthorized: You can only cancel your own payments' });
        }

        if (payment.status !== 'pending') {
            return res.status(400).json({ error: `Cannot cancel a payment that is already ${payment.status}` });
        }

        // 4. Delete the payment
        const { error: deleteError } = await adminSupabase
            .from('payments')
            .delete()
            .eq('id', id);

        if (deleteError) throw deleteError;

        // 5. Invalidate caches
        await cacheService.invalidatePattern(`tenant_dashboard:*`);
        await cacheService.invalidatePattern('payments:*');
        await cacheService.delete(`payment:${id}`);

        res.json({ success: true, message: 'Payment cancelled successfully', id });

    } catch (error) {
        console.error('Error cancelling payment:', error);
        res.status(500).json({ error: error.message || 'Failed to cancel payment' });
    }
});

module.exports = router;
