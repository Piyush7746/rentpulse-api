const Stripe = require('stripe');
const dotenv = require('dotenv');
const path = require('path');

// Load .env from the parent directory
dotenv.config({ path: path.join(__dirname, '../.env') });

async function syncStripe() {
    const testSecretKey = process.argv[2];

    if (!testSecretKey || !testSecretKey.startsWith('sk_test_')) {
        console.error('Error: Please provide your Stripe TEST Secret Key as an argument.');
        console.error('Usage: node scripts/sync-stripe.js sk_test_your_key_here');
        process.exit(1);
    }

    const liveSecretKey = process.env.STRIPE_SECRET_KEY;
    if (!liveSecretKey || !liveSecretKey.startsWith('sk_live_')) {
        console.error('Error: STRIPE_SECRET_KEY in .env must be a LIVE key (sk_live_...)');
        process.exit(1);
    }

    const liveStripe = new Stripe(liveSecretKey);
    const testStripe = new Stripe(testSecretKey);

    console.log('--- Starting Stripe Mirroring (Live -> Test) ---');

    try {
        const liveProducts = await liveStripe.products.list({ active: true });
        console.log(`Found ${liveProducts.data.length} active products in Live mode.`);

        let envOutput = '\n# --- NEW TEST MODE PRICE IDS (Copy to rentpulse-ui/.env) ---\n';

        for (const liveProd of liveProducts.data) {
            console.log(`\nSyncing Product: ${liveProd.name}...`);

            // 1. Create Product in Test Mode
            const productParams = {
                name: liveProd.name,
                metadata: { ...liveProd.metadata, mirrored_from: liveProd.id }
            };
            if (liveProd.description) {
                productParams.description = liveProd.description;
            }

            const testProd = await testStripe.products.create(productParams);

            console.log(`  - Created Test Product: ${testProd.id}`);

            // 2. Fetch Prices for this Product
            const livePrices = await liveStripe.prices.list({ product: liveProd.id, active: true });

            for (const livePrice of livePrices.data) {
                const testPrice = await testStripe.prices.create({
                    product: testProd.id,
                    unit_amount: livePrice.unit_amount,
                    currency: livePrice.currency,
                    recurring: livePrice.recurring ? {
                        interval: livePrice.recurring.interval,
                        interval_count: livePrice.recurring.interval_count
                    } : undefined,
                    metadata: { ...livePrice.metadata, mirrored_from: livePrice.id }
                });

                console.log(`  - Created Test Price: ${testPrice.id} (${livePrice.recurring?.interval || 'one-time'})`);

                // Construct the env variable name based on product name and interval
                const planName = liveProd.name.toUpperCase().replace(/\s+/g, '_');
                const interval = livePrice.recurring?.interval === 'month' && livePrice.recurring.interval_count === 6 ? '6MONTHS' : (livePrice.recurring?.interval || 'ONETIME').toUpperCase();
                envOutput += `VITE_STRIPE_PRICE_${planName}_${interval}=${testPrice.id}\n`;
            }
        }

        console.log('\n--- MIRRORING COMPLETE ---');
        console.log('Please copy the following into your rentpulse-ui/.env file:');
        console.log(envOutput);

    } catch (error) {
        console.error('Migration failed:', error.message);
    }
}

syncStripe();
