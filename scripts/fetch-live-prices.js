const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const { stripe } = require('../lib/stripe');
const fs = require('fs');

async function fetchLivePrices() {
    console.log('--- FETCHING LIVE STRIPE PRICES ---');
    try {
        const prices = await stripe.prices.list({
            active: true,
            expand: ['data.product']
        });

        console.log(`Found ${prices.data.length} active prices in Stripe Live.`);

        const priceMapping = {};

        for (const price of prices.data) {
            const amount = price.unit_amount / 100;
            const interval = price.recurring?.interval;
            const intervalCount = price.recurring?.interval_count;
            const productName = price.product.name.toLowerCase();

            let planKey = '';
            if (productName.includes('starter')) planKey = 'STARTER';
            else if (productName.includes('growth')) planKey = 'GROWTH';
            else if (productName.includes('pro')) planKey = 'PRO';

            if (!planKey) continue;

            let durationKey = '';
            // Match by price interval first
            if (interval === 'month' && intervalCount === 1) durationKey = 'MONTHLY';
            else if (interval === 'month' && intervalCount === 6) durationKey = '6MONTHS';
            else if (interval === 'year') durationKey = 'YEARLY';

            // Fallback: match by product name if price interval is ambiguous
            if (!durationKey || productName.includes('half_year') || productName.includes('6m')) durationKey = '6MONTHS';
            if (productName.includes('yearly') || productName.includes('1y')) durationKey = 'YEARLY';

            if (durationKey) {
                const envVar = `VITE_STRIPE_PRICE_${planKey}_${durationKey}`;
                priceMapping[envVar] = price.id;
                console.log(`${envVar}=${price.id} (${amount} CAD ${durationKey})`);
            }
        }

        if (Object.keys(priceMapping).length === 0) {
            console.log('No matching prices found. Ensure your live Stripe products have "Starter", "Growth", or "Pro" in their names.');
            return;
        }

        // Update UI .env
        const uiEnvPath = path.join(__dirname, '../../rentpulse-ui/.env');
        if (fs.existsSync(uiEnvPath)) {
            let content = fs.readFileSync(uiEnvPath, 'utf8');
            for (const [key, value] of Object.entries(priceMapping)) {
                const regex = new RegExp(`^${key}=.*`, 'm');
                if (regex.test(content)) {
                    content = content.replace(regex, `${key}=${value}`);
                } else {
                    content += `\n${key}=${value}`;
                }
            }
            fs.writeFileSync(uiEnvPath, content);
            console.log('Updated UI .env with live prices.');
        }

    } catch (err) {
        console.error('Error fetching prices:', err.message);
    }
}

fetchLivePrices();
