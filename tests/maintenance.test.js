import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { supabase } from '../lib/supabase';
import app from '../index';
import { createMockChain } from './utils';

describe('Maintenance API', () => {
    const VALID_UUID = 'db70b6f1-f409-4d0f-be34-0535a151d82d';
    const VALID_USER_ID = 'db70b6f1-f409-4d0f-be34-0535a151d82d';

    beforeEach(() => {
        vi.resetAllMocks();
        supabase.from.mockImplementation(() => createMockChain([]));
    });

    describe('GET /api/maintenance', () => {
        it('should fetch and enrich maintenance requests', async () => {
            const mockRequest = { id: VALID_UUID, property_id: VALID_UUID, tenant_id: VALID_UUID, owner_id: VALID_USER_ID };

            supabase.from
                .mockReturnValueOnce(createMockChain([mockRequest])) // Fetch requests
                .mockReturnValueOnce(createMockChain([{ id: VALID_UUID, title: 'Prop 1' }])) // Fetch Prop
                .mockReturnValueOnce(createMockChain([{ id: VALID_UUID, name: 'Tenant 1' }])); // Fetch Tenant

            const res = await request(app).get(`/api/maintenance?userId=${VALID_USER_ID}`);

            expect(res.status).toBe(200);
            expect(res.body[0].property).toBeDefined();
            expect(res.body[0].tenant).toBeDefined();
        });
    });

    describe('POST /api/maintenance', () => {
        it('should create maintenance request', async () => {
            const mockRequest = { id: VALID_UUID, property_id: VALID_UUID, tenant_id: VALID_UUID, created_at: '2023-01-01' };

            supabase.from
                .mockReturnValueOnce(createMockChain([mockRequest])) // Insert
                .mockReturnValueOnce(createMockChain([{ id: VALID_UUID }])) // Prop fetch
                .mockReturnValueOnce(createMockChain([{ id: VALID_UUID }])); // Tenant fetch

            const res = await request(app)
                .post('/api/maintenance')
                .send({ requestData: { property_id: VALID_UUID, tenant_id: VALID_UUID, title: 'Test' }, userId: VALID_USER_ID });

            expect(res.status).toBe(200);
            expect(res.body.result).toBeDefined();
        });
    });

    describe('PUT /api/maintenance/:id', () => {
        it('should update maintenance request', async () => {
            const mockRequest = { id: VALID_UUID, status: 'in_progress', owner_id: VALID_USER_ID, property_id: null, tenant_id: null };

            supabase.from
                .mockReturnValueOnce(createMockChain([mockRequest])); // Update

            const res = await request(app)
                .put(`/api/maintenance/${VALID_UUID}`)
                .send({ requestData: { status: 'in_progress' }, userId: VALID_USER_ID });

            expect(res.status).toBe(200);
        });
    });

    describe('PATCH /api/maintenance/:id/status', () => {
        it('should patch status', async () => {
            const mockRequest = { id: VALID_UUID, status: 'completed', owner_id: VALID_USER_ID };
            supabase.from
                .mockReturnValueOnce(createMockChain([mockRequest])); // Update

            const res = await request(app)
                .patch(`/api/maintenance/${VALID_UUID}/status`)
                .send({ status: 'completed' });

            expect(res.status).toBe(200);
        });
    });

    describe('DELETE /api/maintenance/:id', () => {
        it('should delete request', async () => {
            const mockRequest = { id: VALID_UUID, owner_id: VALID_USER_ID };
            supabase.from
                .mockReturnValueOnce(createMockChain([mockRequest])) // Get single
                .mockReturnValueOnce(createMockChain([])); // Delete

            const res = await request(app).delete(`/api/maintenance/${VALID_UUID}`);

            expect(res.status).toBe(200);
        });
    });
});
