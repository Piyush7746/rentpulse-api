import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { createMockChain } from './utils';
const { supabase } = require('../lib/supabase');
const app = require('../index');

describe('Expenses API', () => {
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

    describe('GET /api/expenses', () => {
        it('should fetch expenses', async () => {
            const mockData = [{ id: VALID_UUID, amount: 100 }];
            supabase.from.mockReturnValue(createMockChain(mockData));

            const res = await request(app).get(`/api/expenses?userId=${VALID_USER_ID}`);

            expect(res.status).toBe(200);
            expect(res.body).toEqual(mockData);
        });
    });

    describe('POST /api/expenses', () => {
        it('should create expense', async () => {
            const mockData = { id: VALID_UUID, amount: 100 };
            supabase.from.mockReturnValue(createMockChain([mockData]));

            const res = await request(app)
                .post('/api/expenses')
                .send({ expenseData: { amount: 100 }, userId: VALID_USER_ID });

            expect(res.status).toBe(200);
            expect(res.body).toEqual(mockData);
        });
    });

    describe('PUT /api/expenses/:id', () => {
        it('should update expense', async () => {
            const mockData = { id: VALID_UUID, amount: 200 };
            supabase.from.mockReturnValue(createMockChain([mockData]));

            const res = await request(app)
                .put(`/api/expenses/${VALID_UUID}`)
                .send({ expenseData: { amount: 200 }, userId: VALID_USER_ID });

            expect(res.status).toBe(200);
            expect(res.body).toEqual(mockData);
        });
    });

    describe('DELETE /api/expenses/:id', () => {
        it('should delete expense', async () => {
            supabase.from.mockReturnValue(createMockChain([]));

            const res = await request(app).delete(`/api/expenses/${VALID_UUID}`);

            expect(res.status).toBe(200);
            expect(res.body.id).toBe(VALID_UUID);
        });
    });
});
