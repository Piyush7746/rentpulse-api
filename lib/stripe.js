const Stripe = require('stripe');

let stripe;

if (process.env.STRIPE_SECRET_KEY) {
    stripe = Stripe(process.env.STRIPE_SECRET_KEY);
} else {
    console.warn("STRIPE_SECRET_KEY is missing. Stripe features will throw errors.");
    // Mock stripe for tests/dev to prevent crash on import
    stripe = {
        customers: { create: async () => { throw new Error('Stripe Key Missing') } },
        checkout: { sessions: { create: async () => { throw new Error('Stripe Key Missing') } } },
        webhooks: { constructEvent: () => { throw new Error('Stripe Key Missing') } }
    };
}

module.exports = { stripe };
