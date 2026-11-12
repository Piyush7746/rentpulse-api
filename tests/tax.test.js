import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';

// Mock auth BEFORE importing app
vi.mock('../middleware/auth', () => (req, res, next) => {
    req.user = { id: 'test-user-id', email: 'test@example.com' };
    next();
});

vi.mock('../middleware/subscriptionMiddleware', () => (req, res, next) => next());

// Import app after mocks
const app = require('../index');
const { supabase } = require('../lib/supabase');
const { cacheService } = require('../lib/cache');

describe('Tax Routes', () => {
    beforeEach(() => {
        vi.restoreAllMocks();

        vi.spyOn(cacheService, 'generateKey').mockReturnValue('test-cache-key');
        vi.spyOn(cacheService, 'get').mockResolvedValue(null);
        vi.spyOn(cacheService, 'set').mockResolvedValue();

        vi.spyOn(supabase, 'from');
    });

    describe('GET /api/tax/estimate', () => {
        it('should calculate tax correctly for a given year', async () => {
            const mockPayments = [
                { amount: 1000, paid_date: '2024-01-15' },
                { amount: 2000, paid_date: '2024-06-20' }
            ];

            const mockExpenses = [
                { amount: 500, date: '2024-02-10', category: 'repairs', is_tax_deductible: true },
                { amount: 300, date: '2024-03-05', category: 'supplies', is_tax_deductible: true }
            ];

            const mockProperties = [
                { annual_mortgage_interest: 100, annual_property_tax: 200, annual_insurance_premium: 300 }
            ];

            // Setup custom implementation for .from()
            supabase.from.mockImplementation((table) => {
                const chain = {
                    select: vi.fn().mockReturnThis(),
                    eq: vi.fn().mockReturnThis(),
                    not: vi.fn().mockReturnThis(), // Added missing .not() mock
                    gte: vi.fn().mockReturnThis(),
                    lte: vi.fn().mockImplementation(() => {
                        if (table === 'properties') {
                            return Promise.resolve({ data: mockProperties, error: null });
                        }
                        if (table === 'payments') {
                            return Promise.resolve({ data: mockPayments, error: null });
                        }
                        if (table === 'expenses') {
                            return Promise.resolve({ data: mockExpenses, error: null });
                        }
                        if (table === 'maintenance_requests') {
                            return Promise.resolve({ data: [], error: null });
                        }
                        return Promise.resolve({ data: [], error: null });
                    })
                };
                // Handle eq returning data for properties specifically
                chain.eq.mockImplementation((col, val) => {
                    if (table === 'properties') {
                        return Promise.resolve({ data: mockProperties, error: null });
                    }
                    return chain;
                });
                return chain;
            });

            const res = await request(app)
                .get('/api/tax/estimate')
                .query({ year: 2024 });

            expect(res.status).toBe(200);
            expect(res.body.summary.totalIncome).toBe(3000);
            expect(res.body.summary.totalExpenses).toBe(800);
            // totalExpenses(800) + interest(100) + tax(200) + insurance(300) = 1400
            expect(res.body.summary.deductibleExpenses).toBe(1400);
            expect(res.body.summary.taxableIncome).toBe(1600); // 3000 - 1400
            expect(res.body.year).toBe(2024);
        });

        it('should handle API errors gracefully', async () => {
            supabase.from.mockImplementation(() => ({
                select: vi.fn().mockReturnThis(),
                eq: vi.fn().mockReturnThis(),
                gte: vi.fn().mockReturnThis(),
                lte: vi.fn().mockResolvedValue({ data: null, error: new Error('DB Error') })
            }));

            const res = await request(app).get('/api/tax/estimate');
            expect(res.status).toBe(400);
            expect(res.body.error).toBe('DB Error');
        });
    });
});
