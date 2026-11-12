const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const { stripe } = require('../lib/stripe');

async function listAllStripeResources() {
    console.log('--- LISTING ALL STRIPE LIVE RESOURCES ---');
    try {
        const products = await stripe.products.list({ active: true });
        console.log(`Products (${products.data.length}):`);
        products.data.forEach(p => console.log(`- ${p.name} (ID: ${p.id})`));

        const prices = await stripe.prices.list({ active: true });
        console.log(`\nPrices (${prices.data.length}):`);
        prices.data.forEach(p => {
            const amount = p.unit_amount / 100;
            console.log(`- ID: ${p.id}, Product: ${p.product}, Amount: ${amount}, Interval: ${p.recurring?.interval}`);
        });

    } catch (err) {
        console.error('Error:', err.message);
    }
}

listAllStripeResources();
