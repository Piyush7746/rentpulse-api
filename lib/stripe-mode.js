/**
 * Determine if Stripe is running in test mode based on the secret key
 */
function isStripeTestMode() {
    const key = process.env.STRIPE_SECRET_KEY;
    return key && key.startsWith('sk_test_');
}

/**
 * Get the appropriate customer ID field name based on Stripe mode
 */
function getCustomerIdField() {
    return isStripeTestMode() ? 'stripe_customer_id_test' : 'stripe_customer_id';
}

/**
 * Get the appropriate subscription ID field name based on Stripe mode
 */
function getSubscriptionIdField() {
    return isStripeTestMode() ? 'stripe_subscription_id_test' : 'stripe_subscription_id';
}

module.exports = {
    isStripeTestMode,
    getCustomerIdField,
    getSubscriptionIdField
};
