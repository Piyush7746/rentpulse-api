import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { createMockChain } from './utils';
const { supabase } = require('../lib/supabase');
const app = require('../index');

describe('History API', () => {
    const VALID_UUID = 'db70b6f1-f409-4d0f-be34-0535a151d82d';
    const VALID_USER_ID = 'db70b6f1-f409-4d0f-be34-0535a151d82d';

    beforeEach(() => {
        vi.restoreAllMocks();
        vi.spyOn(supabase, 'from').mockImplementation(() => createMockChain([]));
        vi.spyOn(supabase.auth, 'verifyOtp');
        vi.spyOn(supabase.auth, 'signInWithOtp');
        vi.spyOn(supabase, 'rpc');
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    describe('GET /api/history/properties', () => {
        it('should fetch property history', async () => {
            const mockData = [{ id: VALID_UUID, activity_type: 'test' }];
            supabase.from.mockReturnValue(createMockChain(mockData));

            const res = await request(app).get(`/api/history/properties?userId=${VALID_USER_ID}`);

            expect(res.status).toBe(200);
            expect(res.body).toEqual(mockData);
            expect(supabase.from).toHaveBeenCalledWith('property_history');
        });
    });

    describe('GET /api/history/tenants', () => {
        it('should fetch tenant history', async () => {
            const mockData = [{ id: VALID_UUID, activity_type: 'test' }];
            supabase.from.mockReturnValue(createMockChain(mockData));

            const res = await request(app).get(`/api/history/tenants?userId=${VALID_USER_ID}`);

            expect(res.status).toBe(200);
            expect(res.body).toEqual(mockData);
            expect(supabase.from).toHaveBeenCalledWith('tenant_history');
        });
    });

    describe('POST /api/history/properties', () => {
        it('should create property history via RPC', async () => {
            const mockData = { id: VALID_UUID };
            supabase.rpc.mockResolvedValue({ data: mockData, error: null });

            const res = await request(app)
                .post('/api/history/properties')
                .send({ historyData: { property_id: VALID_UUID, activity_type: 'log' }, userId: VALID_USER_ID });

            expect(res.status).toBe(200);
            expect(res.body).toEqual(mockData);
            expect(supabase.rpc).toHaveBeenCalledWith('create_property_history', expect.any(Object));
        });
    });

    describe('POST /api/history/tenants', () => {
        it('should create tenant history via RPC', async () => {
            const mockData = { id: VALID_UUID };
            supabase.rpc.mockResolvedValue({ data: mockData, error: null });

            const res = await request(app)
                .post('/api/history/tenants')
                .send({ historyData: { tenant_id: VALID_UUID, activity_type: 'log' }, userId: VALID_USER_ID });

            expect(res.status).toBe(200);
            expect(res.body).toEqual(mockData);
            expect(supabase.rpc).toHaveBeenCalledWith('create_tenant_history', expect.any(Object));
        });
    });
});
