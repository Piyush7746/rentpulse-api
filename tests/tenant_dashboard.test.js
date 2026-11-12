import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { supabase } from '../lib/supabase';
import app from '../index';
import { createMockChain } from './utils';

describe('Tenant Dashboard API', () => {
    const VALID_UUID = 'db70b6f1-f409-4d0f-be34-0535a151d82d';
    const VALID_TENANT_ID = 'db70b6f1-f409-4d0f-be34-0535a151d82d';

    beforeEach(() => {
        vi.resetAllMocks();
        supabase.from.mockImplementation(() => createMockChain([]));
    });

    it('should fetch dashboard data', async () => {
        const mockTenant = { id: VALID_TENANT_ID, user_id: VALID_UUID };
        const mockLease = { id: VALID_UUID, tenant_id: VALID_TENANT_ID };
        const mockProp = { id: VALID_UUID, title: 'Test Prop' };

        supabase.from
            .mockReturnValueOnce(createMockChain([mockTenant])) // tenants fetch
            .mockReturnValueOnce(createMockChain([mockLease])) // leases fetch
            .mockReturnValueOnce(createMockChain([mockProp])); // property fetch

        const res = await request(app).get(`/api/tenant/dashboard?userId=${VALID_UUID}`);

        expect(res.status).toBe(200);
        expect(res.body.tenant).toBeDefined();
        expect(res.body.leases).toBeDefined();
        expect(res.body.payments).toBeDefined();
    });

    describe('Document Isolation', () => {
        it('should filter documents by tenant_id', async () => {
            const mockDoc = { id: VALID_UUID, tenant_id: VALID_TENANT_ID };
            const mockTenant = { id: VALID_TENANT_ID };
            supabase.from
                .mockReturnValueOnce(createMockChain([mockTenant])) // Tenant profile fetch
                .mockReturnValueOnce(createMockChain([])) // leases
                .mockReturnValueOnce(createMockChain([])) // payments
                .mockReturnValueOnce(createMockChain([])) // maintenance
                .mockReturnValueOnce(createMockChain([mockDoc])); // documents

            const res = await request(app).get(`/api/tenant/dashboard?tenantId=${VALID_TENANT_ID}`);

            expect(res.status).toBe(200);
            expect(Array.isArray(res.body.documents)).toBe(true);
            // Verify our mock was called for 'documents' table
            expect(supabase.from).toHaveBeenCalledWith('documents');
        });
    });
});
