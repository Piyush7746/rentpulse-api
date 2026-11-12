const express = require('express');
const router = express.Router();
const { createAdminClient } = require('../lib/supabase');
const { stripe } = require('../lib/stripe');
const { cacheService } = require('../lib/cache');

// This route must be used with express.raw() in the main index.js
router.post('/', express.raw({ type: 'application/json' }), async (req, res) => {
    const sig = req.headers['stripe-signature'];
    const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET;

    let event;

    try {
        event = stripe.webhooks.constructEvent(req.body, sig, endpointSecret);
    } catch (err) {
        console.error(`Webhook Error: ${err.message}`);
        return res.status(400).send(`Webhook Error: ${err.message}`);
    }

    const admin = createAdminClient();

    // Handle the event
    switch (event.type) {
        case 'checkout.session.completed': {
            const session = event.data.object;

            // Check if this is a rent payment
            if (session.metadata?.type === 'rent_payment') {
                const paymentId = session.metadata.payment_id;
                const tenantId = session.metadata.tenant_id;

                console.log(`💳 Processing rent payment webhook for payment ${paymentId}`);

                // Update payment status to paid
                const { data: updatedPayment, error: updateError } = await admin
                    .from('payments')
                    .update({
                        status: 'paid',
                        paid_date: new Date().toISOString().split('T')[0],
                        payment_method: 'stripe',
                        stripe_session_id: session.id
                    })
                    .eq('id', paymentId)
                    .select()
                    .single();

                if (updateError) {
                    console.error(`Failed to update payment ${paymentId}:`, updateError);
                } else {
                    console.log(`✅ Payment ${paymentId} marked as paid via Stripe`);

                    // Invalidate tenant dashboard cache
                    await cacheService.invalidatePattern(`tenant_dashboard:*`);
                }
                break;
            }

            // Otherwise, handle subscription checkout
            const userId = session.metadata.userId;
            const checkoutPlanId = session.metadata.planId;
            const subscriptionId = session.subscription;
            const customerId = session.customer;

            // 1. Check for existing subscription to prevent duplicates
            const { data: existingSub } = await admin.from('subscriptions')
                .select('stripe_subscription_id')
                .eq('user_id', userId)
                .single();

            if (existingSub && existingSub.stripe_subscription_id && existingSub.stripe_subscription_id !== subscriptionId) {
                try {
                    console.log(`Cancelling old subscription ${existingSub.stripe_subscription_id} for user ${userId}`);
                    await stripe.subscriptions.cancel(existingSub.stripe_subscription_id);
                } catch (cancelError) {
                    console.error(`Failed to cancel old sub: ${cancelError.message}`);
                    // Continue anyway to avoid blocking the new subscription
                }
            }

            // 2. Update user subscription
            await admin.from('subscriptions').upsert({
                user_id: userId,
                stripe_customer_id: customerId,
                stripe_subscription_id: subscriptionId,
                plan_id: checkoutPlanId,
                status: 'active',
                updated_at: new Date().toISOString(),
                last_synced_at: new Date().toISOString()
            }, { onConflict: 'user_id' });

            console.log(`User ${userId} subscribed to ${checkoutPlanId}`);
            break;
        }

        case 'customer.subscription.updated':
        case 'customer.subscription.deleted': {
            const sub = event.data.object;
            const status = sub.status;
            const currentPeriodEnd = new Date(sub.current_period_end * 1000);
            const cancelAtPeriodEnd = sub.cancel_at_period_end;

            // Map Stripe plan ID if possible
            let updatedPlanId = sub.metadata?.planId || sub.plan?.metadata?.planId;

            console.log(`Webhook: Subscription ${sub.id} ${event.type}. Status: ${status}`);

            // Find user by customer id
            const { data: userSub } = await admin.from('subscriptions')
                .select('user_id, plan_id')
                .eq('stripe_customer_id', sub.customer)
                .single();

            if (userSub) {
                const updateData = {
                    status: status,
                    current_period_end: currentPeriodEnd,
                    cancel_at_period_end: cancelAtPeriodEnd,
                    last_synced_at: new Date().toISOString()
                };

                // If Stripe explicitly has planId in metadata, use it
                if (updatedPlanId) {
                    updateData.plan_id = updatedPlanId;
                } else if (status === 'canceled' || status === 'unpaid') {
                    // Downgrade to free if deleted or unpaid
                    updateData.plan_id = 'free';
                }

                await admin.from('subscriptions')
                    .update(updateData)
                    .eq('user_id', userSub.user_id);

                console.log(`Updated subscription for user ${userSub.user_id} to ${status}`);
            }
            break;
        }

        case 'invoice.payment_failed': {
            const invoice = event.data.object;
            if (invoice.subscription) {
                const { data: subToFail } = await admin.from('subscriptions')
                    .select('user_id')
                    .eq('stripe_subscription_id', invoice.subscription)
                    .single();

                if (subToFail) {
                    await admin.from('subscriptions').update({
                        status: 'past_due',
                        last_synced_at: new Date().toISOString()
                    }).eq('user_id', subToFail.user_id);
                    console.log(`Marked user ${subToFail.user_id} as past_due due to payment failure`);
                }
            }
            break;
        }

        default:
            console.log(`Unhandled event type ${event.type}`);
    }

    res.send();
});

module.exports = router;
