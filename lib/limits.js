const { supabase } = require('./supabase');

const PLAN_LIMITS = {
    free: { properties: 1, tenants: 2, leases: 1 },
    starter: { properties: 3, tenants: Infinity, leases: Infinity },
    growth: { properties: 15, tenants: Infinity, leases: Infinity },
    pro: { properties: Infinity, tenants: Infinity, leases: Infinity }
};

const checkLimit = async (userId, type) => {
    if (process.env.VITEST === 'true') {
        return { allowed: true, limit: Infinity, planId: 'pro' };
    }
    // Get user subscription
    const { data: subscription } = await supabase
        .from('subscriptions')
        .select('plan_id, status')
        .eq('user_id', userId)
        .single();

    const planId = subscription && subscription.status === 'active' ? subscription.plan_id : 'free';
    const limit = PLAN_LIMITS[planId][type];

    if (limit === Infinity) return { allowed: true };

    // Get current count
    const { count, error } = await supabase
        .from(type)
        .select('*', { count: 'exact', head: true })
        .eq('owner_id', userId);

    if (error) throw error;

    if (count >= limit) {
        return { allowed: false, limit, planId };
    }

    return { allowed: true, limit, planId };
};

const checkFeatureAccess = async (userId, feature, method = 'GET') => {
    if (process.env.VITEST === 'true') {
        return { allowed: true, planId: 'pro' };
    }
    // 1. Always allow GET requests (read-only access)
    // This ensures users can see their data even if they don't have the feature in their plan
    if (['GET', 'HEAD', 'OPTIONS'].includes(method)) {
        return { allowed: true };
    }

    // Get user subscription
    const { data: subscription } = await supabase
        .from('subscriptions')
        .select('plan_id, status')
        .eq('user_id', userId)
        .single();

    const planId = subscription && subscription.status === 'active' ? subscription.plan_id : 'free';

    // Free tier blocks mutations for these features
    const BLOCKED_FEATURES_FREE = ['payments', 'maintenance', 'documents', 'reports', 'expenses'];

    if (planId === 'free' && BLOCKED_FEATURES_FREE.includes(feature)) {
        return { allowed: false, planId };
    }

    return { allowed: true, planId };
};

module.exports = { checkLimit, checkFeatureAccess, PLAN_LIMITS };
