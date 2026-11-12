import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { createMockChain } from './utils';

vi.mock('../middleware/auth', () => (req, res, next) => {
    req.user = { id: 'db70b6f1-f409-4d0f-be34-0535a151d82d', email: 'test@example.com' };
    next();
});

vi.mock('../middleware/subscriptionMiddleware', () => (req, res, next) => next());

const { supabase } = require('../lib/supabase');
const app = require('../index');

describe('Leases API', () => {
    const VALID_UUID = 'db70b6f1-f409-4d0f-be34-0535a151d82d';
    const VALID_USER_ID = 'db70b6f1-f409-4d0f-be34-0535a151d82d';

    beforeEach(() => {
        vi.restoreAllMocks();
        vi.spyOn(supabase, 'from').mockImplementation(() => createMockChain([]));
        vi.spyOn(supabase.auth, 'verifyOtp');
        vi.spyOn(supabase.auth, 'signInWithOtp');
        vi.spyOn(supabase, 'rpc');

        // Mock storage
        if (!supabase.storage) supabase.storage = {};
        vi.spyOn(supabase.storage, 'from').mockImplementation(() => ({
            upload: vi.fn().mockResolvedValue({ error: null }),
            getPublicUrl: vi.fn().mockReturnValue({ data: { publicUrl: 'http://url' } })
        }));
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    const mockLease = { id: VALID_UUID, property_id: VALID_UUID, tenant_id: VALID_UUID, owner_id: VALID_USER_ID };
    const mockProperty = { id: VALID_UUID, title: 'Prop' };
    const mockTenant = { id: VALID_UUID, name: 'Tenant' };

    describe('GET /api/leases', () => {
        it('should fetch leases and enrich them', async () => {
            supabase.from
                .mockReturnValueOnce(createMockChain([mockLease]))
                .mockReturnValueOnce(createMockChain([mockProperty]))
                .mockReturnValueOnce(createMockChain([mockTenant]));

            const res = await request(app).get(`/api/leases?userId=${VALID_USER_ID}`);

            expect(res.status).toBe(200);
            expect(res.body[0].property).toEqual(mockProperty);
            expect(res.body[0].tenant).toEqual(mockTenant);
        });
    });

    describe('POST /api/leases', () => {
        it('should create lease with file upload', async () => {
            // Sequence of supabase.from() calls in POST route with file:
            // 1. insert lease
            // 2. fetch prop for naming (Promise.all)
            // 3. fetch tenant for naming (Promise.all)
            // 4. insert document
            // 5. fetch prop for enrichment (Promise.all)
            // 6. fetch tenant for enrichment (Promise.all)

            supabase.from
                .mockReturnValueOnce(createMockChain([mockLease])) // 1. insert lease
                .mockReturnValueOnce({ select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), single: vi.fn().mockResolvedValue({ data: mockProperty }) }) // 2. naming prop
                .mockReturnValueOnce({ select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), single: vi.fn().mockResolvedValue({ data: mockTenant }) }) // 3. naming tenant
                .mockReturnValueOnce(createMockChain([{ id: VALID_UUID }])) // 4. insert doc
                .mockReturnValueOnce({ select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), single: vi.fn().mockResolvedValue({ data: mockProperty }) }) // 5. enrich prop
                .mockReturnValueOnce({ select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), single: vi.fn().mockResolvedValue({ data: mockTenant }) }); // 6. enrich tenant

            const leaseData = {
                property_id: VALID_UUID,
                tenant_id: VALID_UUID,
                start_date: '2023-01-01',
                end_date: '2024-01-01',
                monthly_rent: 1000,
                security_deposit: 1000
            };

            const res = await request(app)
                .post('/api/leases')
                .field('leaseData', JSON.stringify(leaseData))
                .field('userId', VALID_USER_ID)
                .attach('file', Buffer.from('dummy content'), 'agreement.pdf');

            if (res.status !== 200) {
                console.log('FAIL POST /api/leases:', res.body);
            }

            expect(res.status).toBe(200);
            expect(res.body.document).toBeDefined();
        });
    });

    describe('DELETE /api/leases/:id', () => {
        it('should delete lease', async () => {
            // Sequence:
            // 1. fetch lease (single)
            // 2. fetch prop (Promise.all)
            // 3. fetch tenant (Promise.all)
            // 4. delete lease
            supabase.from
                .mockReturnValueOnce({ select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), single: vi.fn().mockResolvedValue({ data: mockLease }) })
                .mockReturnValueOnce({ select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), single: vi.fn().mockResolvedValue({ data: mockProperty }) })
                .mockReturnValueOnce({ select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), single: vi.fn().mockResolvedValue({ data: mockTenant }) })
                .mockReturnValueOnce(createMockChain([])); // Delete

            const res = await request(app).delete(`/api/leases/${VALID_UUID}`);

            if (res.status !== 200) {
                console.log('FAIL DELETE /api/leases:', res.body);
            }

            expect(res.status).toBe(200);
        });
    });

});