import { vi } from 'vitest';

export const supabase = {
    from: vi.fn(),
    auth: { verifyOtp: vi.fn(), signInWithOtp: vi.fn() },
    storage: { from: vi.fn() },
    rpc: vi.fn()
};
