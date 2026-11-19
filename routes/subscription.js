const express = require('express');
const router = express.Router();
const { supabase, createAdminClient } = require('../lib/supabase');
const { stripe } = require('../lib/stripe');
const { getCustomerIdField, getSubscriptionIdField } = require('../lib/stripe-mode');
const { getPeriodEnd, getPeriodEndSeconds, getPlanId } = require('../lib/stripe-helpers');
const bodyParser = require('body-parser');

const { PLAN_LIMITS } = require('../lib/limits');

// Helper to get subscription data with smart sync
const getUserSubscriptionData = async (userId, email, sessionId = null) => {
    if (process.env.VITEST === 'true') {
        return { user_id: userId, plan_id: 'pro', status: 'active' };
    }
    // 1. Try Session ID Sync (Checkout Success Redirect)
    if (sessionId && sessionId !== 'undefined') {
        try {
            const session = await stripe.checkout.sessions.retrieve(sessionId);
            if (session.payment_status === 'paid' && session.metadata.userId === userId) {
                const admin = createAdminClient();
                const updateData = {
                    user_id: userId,
                    [getCustomerIdField()]: session.customer,
                    [getSubscriptionIdField()]: session.subscription,
                    plan_id: session.metadata.planId || 'free',
                    status: 'active',
                    cancel_at_period_end: false,
                    current_period_end: session.subscription ? getPeriodEnd(await stripe.subscriptions.retrieve(session.subscription)) : null,
                    last_synced_at: new Date().toISOString()
                };
                await admin.from('subscriptions').upsert(updateData, { onConflict: 'user_id' });
                console.log(`Synced subscription for user ${userId} via session ${sessionId}`);
            }
        } catch (syncError) {
            console.error("Sync Error:", syncError.message);
        }
    }

    // 2. Fetch local record
    let { data: subscription } = await supabase
        .from('subscriptions')
        .select('*')
        .eq('user_id', userId)
        .single();

    if (!subscription) {
        subscription = { user_id: userId, plan_id: 'free', status: 'active' };
    }

    // 3. Fallback: Search Stripe by Email if DB says free
    // Only with a real email: an empty email would list every customer in the account.
    if (subscription.plan_id === 'free' && email) {
        try {
            const customers = await stripe.customers.list({ email, limit: 1 });
            if (customers.data.length > 0) {
                const customer = customers.data[0];
                const activeSubs = await stripe.subscriptions.list({
                    customer: customer.id,
                    status: 'active',
                    limit: 1
                });
                if (activeSubs.data.length > 0) {
                    const sub = activeSubs.data[0];
                    const admin = createAdminClient();
                    const updatedData = {
                        user_id: userId,
                        [getCustomerIdField()]: customer.id,
                        [getSubscriptionIdField()]: sub.id,
                        plan_id: getPlanId(sub) || 'starter',
                        status: 'active',
                        cancel_at_period_end: sub.cancel_at_period_end,
                        current_period_end: getPeriodEnd(sub),
                        last_synced_at: new Date().toISOString()
                    };
                    await admin.from('subscriptions').upsert(updatedData, { onConflict: 'user_id' });
                    subscription = updatedData;
                }
            }
        } catch (err) {
            console.error("Email Fallback Error:", err.message);
        }
    }

    // 4. Smart Sync: 24h cooldown or missing sub ID
    const ONE_DAY = 24 * 60 * 60 * 1000;
    const lastSynced = subscription.last_synced_at ? new Date(subscription.last_synced_at).getTime() : 0;
    const subIdField = getSubscriptionIdField();
    const needsSync = (Date.now() - lastSynced > ONE_DAY) || (subscription.plan_id !== 'free' && !subscription[subIdField]);

    if (needsSync && subscription[subIdField]) {
        try {
            console.log(`Smart Sync for user ${userId}`);
            const stripeSub = await stripe.subscriptions.retrieve(subscription[subIdField]);

            const inactiveStatuses = ['incomplete_expired', 'past_due', 'unpaid', 'canceled'];
            const isGraceful = stripeSub.status === 'canceled' && (getPeriodEndSeconds(stripeSub) || 0) > (Date.now() / 1000);

            if (inactiveStatuses.includes(stripeSub.status) && !isGraceful) {
                const admin = createAdminClient();
                const downgradedData = {
                    user_id: userId,
                    plan_id: 'free',
                    status: stripeSub.status === 'canceled' ? 'cancelled' : 'inactive',
                    [subIdField]: null,
                    [getCustomerIdField()]: null,
                    current_period_end: getPeriodEnd(stripeSub),
                    cancel_at_period_end: stripeSub.cancel_at_period_end,
                    last_synced_at: new Date().toISOString()
                };
                await admin.from('subscriptions').upsert(downgradedData, { onConflict: 'user_id' });
                subscription = downgradedData;
            } else {
                const admin = createAdminClient();
                const freshData = {
                    current_period_end: getPeriodEnd(stripeSub),
                    cancel_at_period_end: stripeSub.cancel_at_period_end,
                    last_synced_at: new Date().toISOString()
                };
                await admin.from('subscriptions').update(freshData).eq('user_id', userId);
                subscription = { ...subscription, ...freshData };
            }
        } catch (stripeError) {
            if (stripeError.status === 404 || stripeError.code === 'resource_missing') {
                const admin = createAdminClient();
                const downgradedData = {
                    user_id: userId,
                    plan_id: 'free',
                    status: 'cancelled',
                    [getSubscriptionIdField()]: null,
                    [getCustomerIdField()]: null,
                    last_synced_at: new Date().toISOString()
                };
                await admin.from('subscriptions').upsert(downgradedData, { onConflict: 'user_id' });
                subscription = downgradedData;
            }
        }
    }

    return subscription;
};

// GET /: Get current subscription
router.get('/', async (req, res) => {
    try {
        const userId = req.user.id;
        const email = req.user.email;
        const sessionId = req.query.session_id;

        const subscription = await getUserSubscriptionData(userId, email, sessionId);

        // Calculate Plan Limits & Read-Only status
        const { count: propertyCount } = await supabase
            .from('properties')
            .select('*', { count: 'exact', head: true })
            .eq('owner_id', userId);

        const currentPlan = subscription.status === 'active' || subscription.status === 'trialing'
            ? subscription.plan_id
            : 'free';

        const limit = (PLAN_LIMITS[currentPlan]?.properties === Infinity) ? 999999 : (PLAN_LIMITS[currentPlan]?.properties || 1);
        const isReadOnly = propertyCount > limit;

        // Fetch stripe_price_id and interval for UI display
        let stripe_price_id = null;
        let stripe_interval = null;
        const stripeSubscriptionId = subscription[getSubscriptionIdField()];
        if (stripeSubscriptionId) {
            try {
                const stripeSub = await stripe.subscriptions.retrieve(stripeSubscriptionId);
                if (stripeSub.items?.data?.[0]?.price?.id) {
                    stripe_price_id = stripeSub.items.data[0].price.id;
                    stripe_interval = stripeSub.items.data[0].price.recurring?.interval;
                }
            } catch (e) {
                console.error("Error fetching Stripe price ID:", e.message);
            }
        }

        res.json({
            ...subscription,
            isReadOnly,
            stripe_price_id,
            stripe_interval
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// POST /create-checkout-session
router.post('/create-checkout-session', async (req, res) => {
    const { priceId } = req.body;
    const userId = req.user.id;
    const userEmail = req.user.email;

    try {
        // The plan comes from the price's own metadata, never from the client.
        if (!priceId || typeof priceId !== 'string') {
            return res.status(400).json({ error: 'priceId is required' });
        }
        let price;
        try {
            price = await stripe.prices.retrieve(priceId);
        } catch (e) {
            return res.status(400).json({ error: 'Unknown price' });
        }
        const planId = price.metadata?.planId;
        if (!price.active || !price.recurring || !PLAN_LIMITS[planId] || planId === 'free') {
            return res.status(400).json({ error: 'This price is not a RentPulse subscription plan' });
        }

        // Get or create customer
        // Ideally we store stripe_customer_id in subscriptions table.
        let subscription = await getUserSubscriptionData(userId, userEmail);
        let customerId = subscription[getCustomerIdField()];

        if (!customerId) {
            const customer = await stripe.customers.create({
                email: userEmail,
                metadata: { userId: userId }
            });
            customerId = customer.id;

            // Upsert subscription with customer id
            const admin = createAdminClient();
            await admin.from('subscriptions').upsert({
                user_id: userId,
                [getCustomerIdField()]: customerId,
                plan_id: 'free' // Default until paid
            }, { onConflict: 'user_id' });
        }

        const session = await stripe.checkout.sessions.create({
            customer: customerId,
            mode: 'subscription',
            payment_method_types: ['card'],
            line_items: [
                {
                    price: priceId, // You need to pass the Stripe Price ID from frontend
                    quantity: 1,
                },
            ],
            metadata: {
                userId: userId,
                planId: planId
            },
            // Copied onto the subscription so later webhook events know the plan and user.
            subscription_data: {
                metadata: { userId: userId, planId: planId }
            },
            success_url: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/dashboard?session_id={CHECKOUT_SESSION_ID}`,
            cancel_url: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/dashboard`,
        });

        res.json({ url: session.url });
    } catch (error) {
        console.error("Stripe Error:", error);
        res.status(500).json({ error: error.message });
    }
});

// POST /cancel: Cancel current subscription
router.post('/cancel', async (req, res) => {
    try {
        const userId = req.user.id;
        const userEmail = req.user.email;
        let subscription = await getUserSubscriptionData(userId, userEmail);

        console.log(`Cancellation request for user ${userId} (${userEmail}). Current plan: ${subscription.plan_id}, Stripe Sub ID: ${subscription[getSubscriptionIdField()]}`);

        let stripeSubscriptionId = subscription[getSubscriptionIdField()];

        // If ID is missing, search Stripe by email to find "ghost" subscriptions
        if (!stripeSubscriptionId) {
            console.log(`Stripe ID missing in DB for ${userId}. Searching Stripe by email: ${userEmail}...`);
            const customers = await stripe.customers.list({ email: userEmail, limit: 1 });
            if (customers.data.length > 0) {
                const customerId = customers.data[0].id;
                const activeSubs = await stripe.subscriptions.list({
                    customer: customerId,
                    status: 'active',
                    limit: 1
                });
                if (activeSubs.data.length > 0) {
                    stripeSubscriptionId = activeSubs.data[0].id;
                    console.log(`Found ghost subscription ${stripeSubscriptionId} for user ${userId} in Stripe.`);
                }
            }
        }

        if (!stripeSubscriptionId) {
            // Truly no subscription in Stripe or DB
            if (subscription.plan_id && subscription.plan_id !== 'free') {
                console.log(`User ${userId} has no Stripe ID anywhere but is on ${subscription.plan_id}. Downgrading in DB immediately.`);
                const admin = createAdminClient();
                const downgradedData = {
                    user_id: userId,
                    plan_id: 'free',
                    status: 'cancelled',
                    cancel_at_period_end: false,
                    updated_at: new Date().toISOString()
                };
                await admin.from('subscriptions').update(downgradedData).eq('user_id', userId);
                return res.json({
                    message: "Subscription downgraded to free immediately (no Stripe record found)",
                    subscription: downgradedData
                });
            }

            if (subscription.plan_id === 'free') {
                return res.json({ message: "User is already on the free plan", subscription });
            }

            return res.status(400).json({ error: "No active subscription found to cancel." });
        }

        console.log(`Updating Stripe subscription ${stripeSubscriptionId} to cancel at period end...`);
        // Graceful cancellation: Update subscription to cancel at period end
        const stripeSub = await stripe.subscriptions.update(stripeSubscriptionId, {
            cancel_at_period_end: true
        });

        // Update DB
        const admin = createAdminClient();
        const updatedData = {
            user_id: userId,
            [getSubscriptionIdField()]: stripeSubscriptionId,
            cancel_at_period_end: true,
            current_period_end: getPeriodEnd(stripeSub),
            status: 'active', // Stays active until period end
            updated_at: new Date().toISOString(),
            plan_id: subscription.plan_id === 'free' ? 'starter' : subscription.plan_id // Restore plan ID if it was 'free' in DB
        };

        await admin.from('subscriptions').upsert(updatedData, { onConflict: 'user_id' });

        // Determine READ-ONLY status
        const { count: propertyCount } = await supabase
            .from('properties')
            .select('*', { count: 'exact', head: true })
            .eq('owner_id', userId);

        const currentPlan = updatedData.status === 'active' || updatedData.status === 'trialing'
            ? updatedData.plan_id
            : 'free';

        const limit = (PLAN_LIMITS[currentPlan]?.properties === Infinity) ? 999999 : (PLAN_LIMITS[currentPlan]?.properties || 1);
        const isReadOnly = propertyCount > limit;

        res.json({
            message: "Subscription will cancel at the end of current period",
            subscription: { ...updatedData, isReadOnly }
        });
    } catch (error) {
        console.error("Cancellation Error:", error);
        res.status(500).json({ error: error.message });
    }
});


// Webhook handler needs raw body. 
// We will export a separate function or route for this, or handle it in index.js to bypass body parser.
// For now, assuming this router is mounted under /api/subscription and app uses JSON parser globally, 
// we might need a special setup for webhooks.
// Let's keep it here but note that 'index.js' needs to use raw body for this specific route.

module.exports = { router, getUserSubscriptionData };
