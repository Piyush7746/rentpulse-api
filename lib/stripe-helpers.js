/**
 * Helpers for reading Stripe objects across API versions.
 * Since API version 2025-03-31 ("basil"), the billing period lives on each
 * subscription item, `subscription.plan` is gone, and an invoice's
 * subscription moved to `invoice.parent.subscription_details.subscription`.
 * Each helper also accepts the older shapes.
 */

const firstItem = (sub) => sub?.items?.data?.[0] || null;

/** Unix seconds of the end of the current billing period, or null. */
const getPeriodEndSeconds = (sub) => {
    const value = firstItem(sub)?.current_period_end ?? sub?.current_period_end;
    return typeof value === 'number' ? value : null;
};

/** End of the current billing period as a Date, or null. */
const getPeriodEnd = (sub) => {
    const seconds = getPeriodEndSeconds(sub);
    return seconds === null ? null : new Date(seconds * 1000);
};

/** Our plan id ('starter' | 'growth' | 'pro') from subscription or price metadata, or null. */
const getPlanId = (sub) => {
    const price = firstItem(sub)?.price;
    return sub?.metadata?.planId
        || price?.metadata?.planId
        || (typeof price?.product === 'object' ? price.product?.metadata?.planId : null)
        || sub?.plan?.metadata?.planId
        || null;
};

/** The subscription id an invoice belongs to, or null. */
const getInvoiceSubscriptionId = (invoice) => {
    const value = invoice?.parent?.subscription_details?.subscription ?? invoice?.subscription ?? null;
    return typeof value === 'object' && value !== null ? value.id : value;
};

module.exports = { getPeriodEnd, getPeriodEndSeconds, getPlanId, getInvoiceSubscriptionId };
