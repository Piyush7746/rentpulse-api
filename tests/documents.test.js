import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { createMockChain } from './utils';
const { supabase } = require('../lib/supabase');
const app = require('../index');

describe('Documents API', () => {
    const VALID_UUID = 'db70b6f1-f409-4d0f-be34-0535a151d82d';
    const VALID_USER_ID = 'db70b6f1-f409-4d0f-be34-0535a151d82d';

    beforeEach(() => {
        vi.restoreAllMocks();
        vi.spyOn(supabase, 'from').mockImplementation(() => createMockChain([]));
        vi.spyOn(supabase.auth, 'verifyOtp');
        vi.spyOn(supabase.auth, 'signInWithOtp');
        vi.spyOn(supabase, 'rpc');

        if (!supabase.storage) supabase.storage = {};
        vi.spyOn(supabase.storage, 'from').mockImplementation(() => ({
            upload: vi.fn().mockResolvedValue({ error: null }),
            getPublicUrl: vi.fn().mockReturnValue({ data: { publicUrl: 'http://mock.url' } })
        }));
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    describe('GET /api/documents', () => {
        it('should fetch and enrich documents', async () => {
            const mockDoc = { id: VALID_UUID, property_id: VALID_UUID, tenant_id: VALID_UUID };
            const mockProp = { id: VALID_UUID, title: 'Prop' };
            const mockTenant = { id: VALID_UUID, name: 'Tenant' };

            // Sequential mocks: 1. Documents, 2. Properties, 3. Tenants
            supabase.from
                .mockReturnValueOnce(createMockChain([mockDoc]))
                .mockReturnValueOnce(createMockChain([mockProp]))
                .mockReturnValueOnce(createMockChain([mockTenant]));

            const res = await request(app).get(`/api/documents?userId=${VALID_USER_ID}`);

            expect(res.status).toBe(200);
            expect(res.body[0].property).toEqual(mockProp);
            expect(res.body[0].tenant).toEqual(mockTenant);
        });
    });

    describe('POST /api/documents', () => {
        it('should upload and create document', async () => {
            const mockDoc = { id: VALID_UUID, property_id: VALID_UUID, tenant_id: VALID_UUID };
            // Mocks: 1. Insert Doc, 2. Prop, 3. Tenant
            supabase.from
                .mockReturnValueOnce(createMockChain([mockDoc]))
                .mockReturnValueOnce({ select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), single: vi.fn().mockResolvedValue({ data: {} }) })
                .mockReturnValueOnce({ select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), single: vi.fn().mockResolvedValue({ data: {} }) });


            const res = await request(app)
                .post('/api/documents')
                .field('documentData', JSON.stringify({ property_id: VALID_UUID, tenant_id: VALID_UUID }))
                .field('userId', VALID_USER_ID)
                .attach('file', Buffer.from('test'), 'test.pdf');

            expect(res.status).toBe(200);
            expect(res.body.file_url).toBeUndefined(); // It's enriched but checks mock order
            expect(supabase.storage.from).toHaveBeenCalled();
        });
    });

    describe('DELETE /api/documents/:id', () => {
        it('should delete document', async () => {
            const mockDoc = { id: VALID_UUID };
            // Mocks: 1. Fetch single, 2. Delete
            supabase.from
                .mockReturnValueOnce({ select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), single: vi.fn().mockResolvedValue({ data: mockDoc }) })
                .mockReturnValueOnce(createMockChain([]));

            const res = await request(app).delete(`/api/documents/${VALID_UUID}`);

            expect(res.status).toBe(200);
        });
    });
});

