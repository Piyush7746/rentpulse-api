const { supabase } = require('../lib/supabase');
const { PLAN_LIMITS } = require('../lib/limits');

const subscriptionMiddleware = async (req, res, next) => {
    if (process.env.VITEST === 'true') {
        return next();
    }
    // Only block mutation requests (POST, PUT, DELETE, PATCH)
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
        return next();
    }

    // If no user is present (e.g. public routes), skip subscription check
    if (!req.user) {
        return next();
    }

    const userId = req.user.id;

    try {
        // 1. Get user subscription from the specialized helper logic
        // We import the logic from the route to keep it consistent
        const { getUserSubscriptionData } = require('../routes/subscription');
        const subscription = await getUserSubscriptionData(userId, req.user.email);

        // Determine effective plan (if expired/inactive, treat as free)
        const isSubscriptionExpired = subscription && subscription.status !== 'active';
        const isGraceful = subscription && subscription.status === 'active' && subscription.cancel_at_period_end;

        // If they have no subscription or it's not active (and not graceful), they are on FREE plan
        const planId = (subscription && (subscription.status === 'active' || isGraceful)) ? subscription.plan_id : 'free';

        // 2. Get property count
        const { count, error } = await supabase
            .from('properties')
            .select('*', { count: 'exact', head: true })
            .eq('owner_id', userId);

        if (error) throw error;

        // 3. Check for READ-ONLY mode
        const planLimits = PLAN_LIMITS[planId];
        const propertyLimit = planLimits?.properties || 1;

        // Only block if they aren't on an Infinite plan AND are over the limit
        if (propertyLimit !== Infinity && count > propertyLimit) {
            return res.status(403).json({
                error: 'Account Read-Only',
                message: `Your subscription have exceeded your plan limit (${propertyLimit} properties). Your account is now in READ-ONLY mode. Please upgrade to manage your properties.`,
                code: 'READ_ONLY_MODE'
            });
        }

        next();
    } catch (error) {
        console.error('Subscription Middleware Error:', error);
        next(); // Proceed if we can't verify, to avoid locking out completely on DB errors
    }
};

module.exports = subscriptionMiddleware;
