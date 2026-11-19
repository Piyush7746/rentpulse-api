const { createAdminClient } = require('../lib/supabase');
const { getPeriodEnd, getPlanId } = require('../lib/stripe-helpers');
const { getCustomerIdField, getSubscriptionIdField } = require('../lib/stripe-mode');
const { stripe } = require('../lib/stripe');
require('dotenv').config();

async function syncAllUsers() {
    console.log('--- STARTING GLOBAL STRIPE SYNC ---');
    const supabase = createAdminClient();

    // 1. Fetch all users from auth.users (via service role)
    const { data: users, error: userError } = await supabase.auth.admin.listUsers();

    if (userError) {
        console.error('Error fetching users:', userError.message);
        return;
    }

    console.log(`Found ${users.users.length} users to check.`);

    for (const user of users.users) {
        process.stdout.write(`Syncing user ${user.email}... `);

        try {
            // Check Stripe for this email
            const customers = await stripe.customers.list({
                email: user.email,
                limit: 1
            });

            if (customers.data.length === 0) {
                // No customer in Stripe Live -> Downgrade to free if they have a paid plan in DB
                const { data: currentSub } = await supabase
                    .from('subscriptions')
                    .select('plan_id')
                    .eq('user_id', user.id)
                    .single();

                if (currentSub && currentSub.plan_id !== 'free') {
                    await supabase.from('subscriptions').upsert({
                        user_id: user.id,
                        plan_id: 'free',
                        status: 'cancelled',
                        [getCustomerIdField()]: null,
                        [getSubscriptionIdField()]: null,
                        updated_at: new Date().toISOString()
                    }, { onConflict: 'user_id' });
                    console.log('DOWNGRADED (No Stripe Customer)');
                } else {
                    console.log('OK (Free)');
                }
                continue;
            }

            const customer = customers.data[0];
            const activeSubs = await stripe.subscriptions.list({
                customer: customer.id,
                status: 'active',
                limit: 1
            });

            if (activeSubs.data.length > 0) {
                const sub = activeSubs.data[0];
                await supabase.from('subscriptions').upsert({
                    user_id: user.id,
                    [getCustomerIdField()]: customer.id,
                    [getSubscriptionIdField()]: sub.id,
                    plan_id: getPlanId(sub) || 'starter',
                    status: 'active',
                    cancel_at_period_end: sub.cancel_at_period_end,
                    current_period_end: getPeriodEnd(sub),
                    updated_at: new Date().toISOString()
                }, { onConflict: 'user_id' });
                console.log(`SYNCED (Active: ${getPlanId(sub) || 'starter'})`);
            } else {
                // Customer exists but no active sub -> Free
                await supabase.from('subscriptions').upsert({
                    user_id: user.id,
                    [getCustomerIdField()]: customer.id,
                    plan_id: 'free',
                    status: 'active',
                    [getSubscriptionIdField()]: null,
                    updated_at: new Date().toISOString()
                }, { onConflict: 'user_id' });
                console.log('SYNCED (Free - Customer exists but no sub)');
            }
        } catch (err) {
            console.log(`ERROR: ${err.message}`);
        }
    }

    console.log('--- SYNC COMPLETE ---');
}

syncAllUsers();
