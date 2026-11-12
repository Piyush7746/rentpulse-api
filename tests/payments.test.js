import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { createMockChain } from './utils';

const { supabase } = require('../lib/supabase');
const app = require('../index');

describe('Payments API', () => {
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

    describe('GET /api/payments', () => {
        it('should fetch payments', async () => {
            const mockData = [{ id: VALID_UUID, amount: 500 }];
            supabase.from.mockReturnValue(createMockChain(mockData, 1));

            const res = await request(app).get(`/api/payments?userId=${VALID_USER_ID}`);

            expect(res.status).toBe(200);
            expect(res.body.items).toEqual(mockData);
        });
    });

    describe('POST /api/payments', () => {
        it('should create payment', async () => {
            const mockData = { id: VALID_UUID, amount: 500 };
            supabase.from.mockReturnValue(createMockChain([mockData]));

            const res = await request(app)
                .post('/api/payments')
                .send({ paymentData: { amount: 500 }, userId: VALID_USER_ID });

            expect(res.status).toBe(200);
            expect(res.body).toEqual(mockData);
        });
    });

    describe('PUT /api/payments/:id', () => {
        it('should update payment', async () => {
            const mockData = { id: VALID_UUID, amount: 600 };
            supabase.from.mockReturnValue(createMockChain([mockData]));

            const res = await request(app)
                .put(`/api/payments/${VALID_UUID}`)
                .send({ paymentData: { amount: 600 } });

            expect(res.status).toBe(200);
            expect(res.body).toEqual(mockData);
        });
    });

    describe('PATCH /api/payments/:id/paid', () => {
        it('should mark as paid', async () => {
            const mockData = { id: VALID_UUID, status: 'paid' };
            supabase.from.mockReturnValue(createMockChain([mockData]));

            const res = await request(app).patch(`/api/payments/${VALID_UUID}/paid`);

            expect(res.status).toBe(200);
            expect(res.body.status).toBe('paid');
        });
    });

    describe('DELETE /api/payments/:id', () => {
        it('should delete payment', async () => {
            supabase.from.mockReturnValue(createMockChain([]));

            const res = await request(app).delete(`/api/payments/${VALID_UUID}`);

            expect(res.status).toBe(200);
            expect(res.body).toBe(VALID_UUID);
        });
    });
});
