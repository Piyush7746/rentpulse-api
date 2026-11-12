const path = require('path');
require('dotenv').config({ path: '../.env' });
require('dotenv').config({ path: '../.env.local', override: true });

const { createClient } = require('@supabase/supabase-js');
const { stripe } = require('../lib/stripe'); // This ensures we use the same stripe instance init logic
const { getCustomerIdField, getSubscriptionIdField, isStripeTestMode } = require('../lib/stripe-mode');

// Create admin client manually since we can't import the lib file easily without relative path mess
const supabase = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

async function runSync() {
    console.log("Stripe Test Mode?", isStripeTestMode());
    console.log("Stripe Key:", process.env.STRIPE_SECRET_KEY ? process.env.STRIPE_SECRET_KEY.slice(0, 10) : 'None');

    const [email, userId] = process.argv.slice(2);
    if (!email || !userId) {
        console.error('Usage: node scripts/debug_sub.js <email> <user-id>');
        process.exit(1);
    }

    console.log(`Syncing for ${email} (${userId})...`);

    try {
        // SIMULATING getUserSubscriptionData LOGIC
        // 1. Fetch Local
        let { data: subscription } = await supabase
            .from('subscriptions')
            .select('*')
            .eq('user_id', userId)
            .single();

        console.log("Local DB State:", subscription);

        if (!subscription || subscription.plan_id === 'free') {
            console.log("Plan is Free/Missing. Searching Stripe by email...");
            const customers = await stripe.customers.list({ email, limit: 1 });
            console.log("Customers found:", customers.data.length);

            if (customers.data.length > 0) {
                const customer = customers.data[0];
                console.log("Checking subs for customer:", customer.id);

                const activeSubs = await stripe.subscriptions.list({
                    customer: customer.id,
                    status: 'active',
                    limit: 1
                });
                console.log("Active Plans Found:", activeSubs.data.length);

                if (activeSubs.data.length > 0) {
                    const sub = activeSubs.data[0];
                    console.log("Found Active Sub:", sub.id, sub.plan.id, sub.status);

                    const updatedData = {
                        user_id: userId,
                        plan_id: 'starter', // Hardcode for now or map from price
                        status: 'active',
                        last_synced_at: new Date().toISOString()
                    };

                    // Update DB
                    const { error } = await supabase.from('subscriptions').upsert(updatedData, { onConflict: 'user_id' });
                    console.log("DB Update Result:", error || "Success");
                } else {
                    console.log("No active subscriptions found for this customer.");
                    // Check trialing?
                    const trialingSubs = await stripe.subscriptions.list({
                        customer: customer.id,
                        status: 'trialing',
                        limit: 1
                    });
                    console.log("Trialing Plans Found:", trialingSubs.data.length);
                }
            }
        } else {
            console.log("User is already on plan:", subscription.plan_id);
        }

    } catch (e) {
        console.error("Sync Failed:", e);
    }
}

runSync();
