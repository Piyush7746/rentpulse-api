/**
 * Creates the RentPulse subscription products and prices in your Stripe account
 * and writes their price IDs into the UI's .env file.
 *
 * Safe to re-run: prices are found by lookup key and reused.
 * Amounts match the plans shown in the UI's PricingModal (USD).
 *
 * Usage (from RentPulse_API-main):
 *   node scripts/setup-stripe.js                 # uses STRIPE_SECRET_KEY from .env/.env.local (test key)
 *   node scripts/setup-stripe.js --ui-env ../RentPulse-ui-main/.env
 *   node scripts/setup-stripe.js --live          # allow a live key (sk_live_...)
 */
const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
if (process.env.STRIPE_MODE !== 'live') {
    require('dotenv').config({ path: path.join(__dirname, '../.env.local'), override: true });
}
const Stripe = require('stripe');

const PLANS = [
    { id: 'starter', name: 'RentPulse Starter', amounts: { monthly: 10, half_yearly: 54, yearly: 96 } },
    { id: 'growth', name: 'RentPulse Growth', amounts: { monthly: 25, half_yearly: 135, yearly: 240 } },
    { id: 'pro', name: 'RentPulse Pro', amounts: { monthly: 50, half_yearly: 270, yearly: 480 } },
];

const PERIODS = {
    monthly: { recurring: { interval: 'month', interval_count: 1 }, envSuffix: 'MONTHLY' },
    half_yearly: { recurring: { interval: 'month', interval_count: 6 }, envSuffix: '6MONTHS' },
    yearly: { recurring: { interval: 'year', interval_count: 1 }, envSuffix: 'YEARLY' },
};

const CURRENCY = 'usd';

const args = process.argv.slice(2);
const argValue = (flag) => {
    const i = args.indexOf(flag);
    return i === -1 ? null : args[i + 1];
};

async function findOrCreateProduct(stripe, plan) {
    const existing = await stripe.products.search({ query: `metadata['rentpulse_plan']:'${plan.id}'` });
    if (existing.data.length > 0) return existing.data[0];
    return stripe.products.create({
        name: plan.name,
        metadata: { rentpulse_plan: plan.id, planId: plan.id },
    });
}

async function findOrCreatePrice(stripe, product, plan, periodKey) {
    const lookupKey = `rentpulse_${plan.id}_${periodKey}`;
    const period = PERIODS[periodKey];
    const unitAmount = plan.amounts[periodKey] * 100;

    const existing = await stripe.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 });
    const found = existing.data[0];
    if (found && found.unit_amount === unitAmount && found.currency === CURRENCY
        && found.recurring?.interval === period.recurring.interval
        && found.recurring?.interval_count === period.recurring.interval_count) {
        return { price: found, created: false };
    }

    // transfer_lookup_key moves the key off an outdated price, if any.
    const price = await stripe.prices.create({
        product: product.id,
        currency: CURRENCY,
        unit_amount: unitAmount,
        recurring: period.recurring,
        lookup_key: lookupKey,
        transfer_lookup_key: Boolean(found),
        metadata: { planId: plan.id, period: periodKey },
    });
    return { price, created: true };
}

function writeEnv(envPath, values) {
    let content = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
    for (const [key, value] of Object.entries(values)) {
        const line = `${key}=${value}`;
        const re = new RegExp(`^${key}=.*$`, 'm');
        content = re.test(content) ? content.replace(re, line) : `${content.replace(/\n?$/, '\n')}${line}\n`;
    }
    fs.writeFileSync(envPath, content);
}

async function main() {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key || !/^(sk|rk)_(test|live)_/.test(key)) {
        console.error('STRIPE_SECRET_KEY is missing. Add your Stripe secret key to RentPulse_API-main/.env.local first.');
        process.exit(1);
    }
    const isLive = key.includes('_live_');
    if (isLive && !args.includes('--live')) {
        console.error('STRIPE_SECRET_KEY is a LIVE key. Re-run with --live if you really want to create live prices.');
        process.exit(1);
    }

    const stripe = Stripe(key);
    console.log(`Setting up RentPulse plans in Stripe (${isLive ? 'LIVE' : 'test'} mode)...`);

    const envValues = {};
    for (const plan of PLANS) {
        const product = await findOrCreateProduct(stripe, plan);
        for (const periodKey of Object.keys(PERIODS)) {
            const { price, created } = await findOrCreatePrice(stripe, product, plan, periodKey);
            const envKey = `VITE_STRIPE_PRICE_${plan.id.toUpperCase()}_${PERIODS[periodKey].envSuffix}`;
            envValues[envKey] = price.id;
            console.log(`  ${created ? 'created ' : 'existing'} ${envKey}=${price.id}  ($${plan.amounts[periodKey]})`);
        }
    }

    const uiEnv = path.resolve(argValue('--ui-env') || path.join(__dirname, '../../RentPulse-ui-main/.env'));
    if (fs.existsSync(path.dirname(uiEnv))) {
        writeEnv(uiEnv, envValues);
        console.log(`\nWrote ${Object.keys(envValues).length} price IDs to ${uiEnv}. Restart the UI dev server to pick them up.`);
    } else {
        console.log('\nUI folder not found; add these lines to the UI .env yourself (shown above).');
    }
}

main().catch((error) => {
    console.error('Stripe setup failed:', error.message);
    process.exit(1);
});
