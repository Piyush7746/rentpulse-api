import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { supabase } from '../lib/supabase';
import app from '../index';
import { createMockChain } from './utils';

describe('Tenants API', () => {
    const VALID_UUID = 'db70b6f1-f409-4d0f-be34-0535a151d82d';
    const VALID_USER_ID = 'db70b6f1-f409-4d0f-be34-0535a151d82d';

    beforeEach(() => {
        vi.resetAllMocks();
        // Default mock implementation
        supabase.from.mockImplementation(() => createMockChain([]));
    });

    describe('POST /api/tenants', () => {
        it('should create a new tenant if email is unique', async () => {
            const mockTenant = { id: VALID_UUID, name: 'John Doe', email: 'john@example.com' };

            supabase.from
                .mockReturnValueOnce(createMockChain([])) // email check
                .mockReturnValueOnce(createMockChain([mockTenant])); // insert

            const res = await request(app)
                .post('/api/tenants')
                .send({ tenantData: { name: 'John Doe', email: 'john@example.com' }, userId: VALID_USER_ID });

            expect(res.status).toBe(200);
            expect(res.body).toEqual(mockTenant);
        });

        it('should return 400 if email already exists', async () => {
            supabase.from.mockReturnValueOnce(createMockChain([{ id: VALID_UUID }]));

            const res = await request(app)
                .post('/api/tenants')
                .send({ tenantData: { email: 'john@example.com' }, userId: VALID_USER_ID });

            expect(res.status).toBe(400);
            expect(res.body.error).toMatch(/already assigned/);
        });

        it('should handle DB error during check', async () => {
            supabase.from.mockReturnValueOnce(createMockChain([], null, { message: 'DB fail' }));
            const res = await request(app).post('/api/tenants').send({ tenantData: { email: 'test' }, userId: VALID_USER_ID });
            expect(res.status).toBe(400);
            expect(res.body.error).toBe('DB fail');
        });

        it('should handle DB error during insert', async () => {
            supabase.from
                .mockReturnValueOnce(createMockChain([]))
                .mockReturnValueOnce(createMockChain([], null, { message: 'Insert fail' }));

            const res = await request(app).post('/api/tenants').send({ tenantData: { email: 'unique' }, userId: VALID_USER_ID });
            expect(res.status).toBe(400);
            expect(res.body.error).toBe('Insert fail');
        });
    });

    describe('GET /api/tenants', () => {
        it('should fetch tenants', async () => {
            const mockData = [{ id: VALID_UUID }];
            supabase.from.mockReturnValueOnce(createMockChain(mockData, 1));

            const res = await request(app).get(`/api/tenants?userId=${VALID_USER_ID}`);

            expect(res.status).toBe(200);
            expect(res.body.items).toEqual(mockData);
        });

        it('should handle fetch error', async () => {
            supabase.from.mockReturnValueOnce(createMockChain([], 0, { message: 'Fetch Fail' }));
            const res = await request(app).get(`/api/tenants?userId=${VALID_USER_ID}`);
            expect(res.status).toBe(400);
        });
    });

    describe('PUT /api/tenants/:id', () => {
        it('should update tenant', async () => {
            const updatedTenant = { id: VALID_UUID };
            supabase.from
                .mockReturnValueOnce(createMockChain([])) // email check
                .mockReturnValueOnce(createMockChain([updatedTenant])); // update

            const res = await request(app)
                .put(`/api/tenants/${VALID_UUID}`)
                .send({ tenantData: { email: 'new@example.com' }, userId: VALID_USER_ID });

            expect(res.status).toBe(200);
        });

        it('should fail update if email taken', async () => {
            supabase.from.mockReturnValueOnce(createMockChain([{ id: 'other-uuid' }]));
            const res = await request(app).put(`/api/tenants/${VALID_UUID}`).send({ tenantData: { email: 'taken' }, userId: VALID_USER_ID });
            expect(res.status).toBe(400);
        });
    });

    describe('DELETE /api/tenants/:id', () => {
        it('should delete tenant', async () => {
            supabase.from.mockReturnValueOnce(createMockChain([]));

            const res = await request(app).delete(`/api/tenants/${VALID_UUID}`);

            expect(res.status).toBe(200);
        });
    });
});
