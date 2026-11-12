import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { createMockChain } from './utils';
const { supabase } = require('../lib/supabase');
const app = require('../index');

describe('Applications API', () => {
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

    describe('GET /api/applications', () => {
        it('should fetch applications', async () => {
            const mockData = [{ id: VALID_UUID, status: 'pending' }];
            const chain = createMockChain(mockData);
            supabase.from.mockReturnValue(chain);

            const res = await request(app).get(`/api/applications?userId=${VALID_USER_ID}`);

            expect(res.status).toBe(200);
            expect(res.body).toEqual(mockData);
            expect(supabase.from).toHaveBeenCalledWith('applications');
        });
    });

    describe('POST /api/applications', () => {
        it('should create application', async () => {
            const mockData = { id: VALID_UUID, status: 'pending' };
            const chain = createMockChain(mockData);
            supabase.from.mockReturnValue(chain);

            const res = await request(app)
                .post('/api/applications')
                .send({ applicationData: { status: 'pending' }, userId: VALID_USER_ID });

            expect(res.status).toBe(200);
            expect(res.body).toEqual(mockData);
        });
    });

    describe('POST /api/applications/public', () => {
        it('should create application anonymously', async () => {
            const chain = createMockChain([]);
            supabase.from.mockReturnValue(chain);

            const res = await request(app)
                .post('/api/applications/public')
                .send({ applicationData: { status: 'pending' } });

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
        });
    });

    describe('PATCH /api/applications/:id/status', () => {
        it('should update status', async () => {
            const mockData = { id: VALID_UUID, status: 'approved' };
            const chain = createMockChain([mockData]);
            supabase.from.mockReturnValue(chain);

            const res = await request(app)
                .patch(`/api/applications/${VALID_UUID}/status`)
                .send({ status: 'approved' });

            expect(res.status).toBe(200);
            expect(res.body).toEqual(mockData);
        });
    });

    describe('DELETE /api/applications/:id', () => {
        it('should delete application', async () => {
            const chain = createMockChain([]);
            supabase.from.mockReturnValue(chain);

            const res = await request(app).delete(`/api/applications/${VALID_UUID}`);

            expect(res.status).toBe(200);
            expect(res.body).toBe(VALID_UUID);
        });
    });
});
