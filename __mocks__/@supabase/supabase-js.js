const { vi } = require('vitest');

const auth = {
    signUp: vi.fn(),
    signInWithPassword: vi.fn(),
    signInWithOtp: vi.fn(),
    verifyOtp: vi.fn(),
    signOut: vi.fn(),
    getSession: vi.fn(),
    getUser: vi.fn(),
    onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    setSession: vi.fn(),
};

const storage = {
    from: vi.fn(() => ({
        upload: vi.fn(() => Promise.resolve({ data: { path: 'path/to/file' }, error: null })),
        getPublicUrl: vi.fn(() => ({ data: { publicUrl: 'https://example.com/file.jpg' } })),
        remove: vi.fn(() => Promise.resolve({ data: {}, error: null })),
        list: vi.fn(() => Promise.resolve({ data: [], error: null })),
        download: vi.fn(() => Promise.resolve({ data: new Blob([]), error: null })),
    })),
};

const client = {
    from: vi.fn(),
    rpc: vi.fn(),
    auth,
    storage,
};

module.exports = {
    createClient: vi.fn(() => client),
};
