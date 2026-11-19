const express = require('express');
const router = express.Router();
const { createAdminClient } = require('../lib/supabase');
const { stripe } = require('../lib/stripe');
const { cacheService } = require('../lib/cache');
const { getCustomerIdField, getSubscriptionIdField } = require('../lib/stripe-mode');
const { getPeriodEnd, getPlanId, getInvoiceSubscriptionId } = require('../lib/stripe-helpers');

// This route must be used with express.raw() in the main index.js
router.post('/', express.raw({ type: 'application/json' }), async (req, res) => {
    const sig = req.headers['stripe-signature'];
    const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!endpointSecret) {
        console.error('Webhook Error: STRIPE_WEBHOOK_SECRET is not set');
        return res.status(500).send('Webhook not configured');
    }

    let event;

    try {
        event = stripe.webhooks.constructEvent(req.body, sig, endpointSecret);
    } catch (err) {
        console.error(`Webhook Error: ${err.message}`);
        return res.status(400).send(`Webhook Error: ${err.message}`);
    }

    const admin = createAdminClient();
    // Test-mode and live-mode Stripe IDs are stored in separate columns.
    const customerIdField = getCustomerIdField();
    const subscriptionIdField = getSubscriptionIdField();

    try {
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
                    // Throwing returns a 500 so Stripe retries the event.
                    throw new Error(`Failed to update payment ${paymentId}: ${updateError.message}`);
                } else {
                    console.log(`✅ Payment ${paymentId} marked as paid via Stripe`);

                    // Invalidate tenant dashboard cache
                    await cacheService.invalidatePattern(`tenant_dashboard:*`);
                }
                break;
            }

            // Otherwise, handle subscription checkout
            if (session.mode !== 'subscription' || !session.metadata?.userId) {
                console.log(`Ignoring checkout session ${session.id} (not a RentPulse subscription)`);
                break;
            }
            const userId = session.metadata.userId;
            const checkoutPlanId = session.metadata.planId;
            const subscriptionId = session.subscription;
            const customerId = session.customer;

            // 1. Check for existing subscription to prevent duplicates
            const { data: existingSub } = await admin.from('subscriptions')
                .select(subscriptionIdField)
                .eq('user_id', userId)
                .maybeSingle();

            const oldSubscriptionId = existingSub?.[subscriptionIdField];
            if (oldSubscriptionId && oldSubscriptionId !== subscriptionId) {
                try {
                    console.log(`Cancelling old subscription ${oldSubscriptionId} for user ${userId}`);
                    await stripe.subscriptions.cancel(oldSubscriptionId);
                } catch (cancelError) {
                    console.error(`Failed to cancel old sub: ${cancelError.message}`);
                    // Continue anyway to avoid blocking the new subscription
                }
            }

            // 2. Update user subscription
            let currentPeriodEnd = null;
            try {
                currentPeriodEnd = getPeriodEnd(await stripe.subscriptions.retrieve(subscriptionId));
            } catch (e) {
                console.error(`Could not read period end for ${subscriptionId}: ${e.message}`);
            }

            const { error: upsertError } = await admin.from('subscriptions').upsert({
                user_id: userId,
                [customerIdField]: customerId,
                [subscriptionIdField]: subscriptionId,
                plan_id: checkoutPlanId,
                status: 'active',
                cancel_at_period_end: false,
                current_period_end: currentPeriodEnd,
                updated_at: new Date().toISOString(),
                last_synced_at: new Date().toISOString()
            }, { onConflict: 'user_id' });
            if (upsertError) throw new Error(`Failed to save subscription for ${userId}: ${upsertError.message}`);

            console.log(`User ${userId} subscribed to ${checkoutPlanId}`);
            break;
        }

        case 'customer.subscription.updated':
        case 'customer.subscription.deleted': {
            const sub = event.data.object;
            const status = sub.status;
            const currentPeriodEnd = getPeriodEnd(sub);
            const cancelAtPeriodEnd = sub.cancel_at_period_end;

            // Map Stripe plan ID if possible
            let updatedPlanId = getPlanId(sub);

            console.log(`Webhook: Subscription ${sub.id} ${event.type}. Status: ${status}`);

            // Find user by customer id
            const { data: userSub } = await admin.from('subscriptions')
                .select(`user_id, plan_id, ${subscriptionIdField}`)
                .eq(customerIdField, sub.customer)
                .maybeSingle();

            // Ignore events for a subscription the user has already replaced
            if (userSub && userSub[subscriptionIdField] && userSub[subscriptionIdField] !== sub.id) {
                console.log(`Ignoring ${event.type} for replaced subscription ${sub.id}`);
                break;
            }

            if (userSub) {
                const updateData = {
                    status: status,
                    current_period_end: currentPeriodEnd,
                    cancel_at_period_end: cancelAtPeriodEnd,
                    last_synced_at: new Date().toISOString()
                };

                if (status === 'canceled' || status === 'unpaid' || event.type === 'customer.subscription.deleted') {
                    // Downgrade to free if deleted or unpaid
                    updateData.plan_id = 'free';
                } else if (updatedPlanId) {
                    // Plan from Stripe metadata (e.g. after a plan change)
                    updateData.plan_id = updatedPlanId;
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
            const invoiceSubscriptionId = getInvoiceSubscriptionId(invoice);
            if (invoiceSubscriptionId) {
                const { data: subToFail } = await admin.from('subscriptions')
                    .select('user_id')
                    .eq(subscriptionIdField, invoiceSubscriptionId)
                    .maybeSingle();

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
    } catch (handlerError) {
        // A 500 makes Stripe retry the event later.
        console.error(`Webhook handler error for ${event.type}:`, handlerError.message);
        return res.status(500).send('Webhook handler error');
    }

    res.send();
});

module.exports = router;
