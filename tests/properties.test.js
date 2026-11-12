import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';

// Mock auth BEFORE importing app
vi.mock('../middleware/auth', () => (req, res, next) => {
    req.user = { id: 'db70b6f1-f409-4d0f-be34-0535a151d82d', email: 'test@example.com' };
    next();
});

// Import app after mock
import app from '../index';
const { supabase } = require('../lib/supabase');
import { createMockChain } from './utils';

describe('Properties API', () => {
    const VALID_UUID = 'db70b6f1-f409-4d0f-be34-0535a151d82d';
    const VALID_USER_ID = 'db70b6f1-f409-4d0f-be34-0535a151d82d';

    beforeEach(() => {
        vi.resetAllMocks();
        vi.spyOn(supabase, 'from').mockImplementation(() => createMockChain([]));
    });

    describe('GET /api/properties', () => {
        it('should fetch properties successfully', async () => {
            const mockData = [{ id: VALID_UUID, title: 'Test Property' }];
            supabase.from.mockReturnValueOnce(createMockChain(mockData, 1));

            const res = await request(app).get(`/api/properties?userId=${VALID_USER_ID}`);

            expect(res.status).toBe(200);
            expect(res.body.items).toEqual(mockData);
        });

        it('should handle search term', async () => {
            supabase.from.mockReturnValueOnce(createMockChain([], 0));
            const res = await request(app).get(`/api/properties?userId=${VALID_USER_ID}&search=luxury`);
            expect(res.status).toBe(200);
        });

        it('should handle fetch error', async () => {
            supabase.from.mockReturnValueOnce(createMockChain([], 0, { message: 'Fetch error' }));
            const res = await request(app).get(`/api/properties?userId=${VALID_USER_ID}`);
            expect(res.status).toBe(400);
        });
    });

    describe('POST /api/properties', () => {
        it('should create property', async () => {
            const mockProp = { id: VALID_UUID, title: 'New Prop' };
            supabase.from.mockReturnValueOnce(createMockChain([mockProp]));

            const res = await request(app)
                .post('/api/properties')
                .send({ propertyData: JSON.stringify({ title: 'New Prop' }), userId: VALID_USER_ID });

            expect(res.status).toBe(200);
            expect(res.body).toEqual(mockProp);
        });

        it('should handle creation error', async () => {
            supabase.from.mockReturnValueOnce(createMockChain([], null, { message: 'Create error' }));
            const res = await request(app)
                .post('/api/properties')
                .send({ propertyData: JSON.stringify({ title: 'New Prop' }), userId: VALID_USER_ID });
            expect(res.status).toBe(400);
        });
    });

    describe('GET /api/properties/:id', () => {
        it('should fetch single property', async () => {
            const mockProp = { id: VALID_UUID };
            supabase.from.mockReturnValueOnce(createMockChain([mockProp]));

            const res = await request(app).get(`/api/properties/${VALID_UUID}`);

            expect(res.status).toBe(200);
            expect(res.body).toEqual(mockProp);
        });
    });
});
