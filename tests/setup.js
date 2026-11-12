import { vi } from 'vitest';

// Pre-define the mock chain helper
const createMockChain = (data = [], count = null, error = null) => {
    let isSingle = false;
    const chain = {
        then: (onFullfilled) => {
            const result = {
                data: isSingle ? (Array.isArray(data) && data.length > 0 ? data[0] : (Array.isArray(data) && data.length === 0 ? null : data)) : data,
                count,
                error: error || null
            };
            return Promise.resolve(result).then(onFullfilled);
        },
        catch: (reject) => Promise.reject(error).catch(reject),
    };
    const methods = ['select', 'insert', 'update', 'delete', 'eq', 'neq', 'gt', 'lt', 'gte', 'lte', 'like', 'ilike', 'is', 'in', 'contains', 'range', 'order', 'limit', 'offset', 'or', 'match', 'url', 'csv', 'head', 'upsert'];
    methods.forEach(method => { chain[method] = vi.fn(() => chain); });
    chain.single = vi.fn(() => { isSingle = true; return chain; });
    chain.maybeSingle = vi.fn(() => { isSingle = true; return chain; });
    return chain;
};

// Create the shared mock client
const mockSupabaseClient = {
    from: vi.fn(() => createMockChain([])),
    auth: {
        verifyOtp: vi.fn(),
        signInWithOtp: vi.fn(),
        signInWithPassword: vi.fn(),
        signUp: vi.fn(),
        signOut: vi.fn(),
        getSession: vi.fn(),
        getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'db70b6f1-f409-4d0f-be34-0535a151d82d', email: 'test@example.com' } }, error: null })
    },
    storage: { from: vi.fn(() => ({ upload: vi.fn().mockResolvedValue({ data: {}, error: null }), getPublicUrl: vi.fn().mockReturnValue({ data: { publicUrl: 'http://mock.url' } }) })) },
    rpc: vi.fn(() => createMockChain([]))
};

const mockCreateAdminClient = vi.fn(() => mockSupabaseClient);

// Set the global for the lib/supabase bypass
global.__SUPABASE_MOCK__ = {
    supabase: mockSupabaseClient,
    createAdminClient: mockCreateAdminClient
};

// Mock lib/supabase for ESM imports
vi.mock('../lib/supabase', () => ({
    supabase: mockSupabaseClient,
    createAdminClient: mockCreateAdminClient
}));

// Mock the base library
vi.mock('@supabase/supabase-js', () => ({
    createClient: vi.fn(() => mockSupabaseClient)
}));

// Mock authMiddleware to bypass token validation and inject a mock user
vi.mock('../middleware/auth', () => {
    return (req, res, next) => {
        req.user = { id: 'db70b6f1-f409-4d0f-be34-0535a151d82d', email: 'test@example.com' };
        next();
    };
});

// Mock subscriptionMiddleware to bypass limit checks
vi.mock('../middleware/subscriptionMiddleware', () => {
    return (req, res, next) => {
        next();
    };
});

// Mock cacheService
vi.mock('../lib/cache', () => {
    return {
        cacheService: {
            get: vi.fn().mockResolvedValue(null),
            set: vi.fn().mockResolvedValue(undefined),
            delete: vi.fn().mockResolvedValue(undefined),
            invalidatePattern: vi.fn().mockResolvedValue(undefined),
            generateKey: vi.fn().mockReturnValue('mock-key')
        }
    };
});

// Mock checkLimit and checkFeatureAccess
vi.mock('../lib/limits', () => {
    return {
        checkLimit: vi.fn().mockResolvedValue({ allowed: true, limit: Infinity, planId: 'pro' }),
        checkFeatureAccess: vi.fn().mockResolvedValue({ allowed: true, planId: 'pro' }),
        PLAN_LIMITS: {
            free: { properties: 1, tenants: 2, leases: 1 },
            starter: { properties: 3, tenants: Infinity, leases: Infinity },
            growth: { properties: 15, tenants: Infinity, leases: Infinity },
            pro: { properties: Infinity, tenants: Infinity, leases: Infinity }
        }
    };
});

// Mock redis
vi.mock('../lib/redis', () => {
    return {
        redis: {
            get: vi.fn().mockResolvedValue(null),
            set: vi.fn().mockResolvedValue('OK'),
            del: vi.fn().mockResolvedValue(1),
            keys: vi.fn().mockResolvedValue([]),
            on: vi.fn(),
            connect: vi.fn().mockResolvedValue(undefined)
        }
    };
});
