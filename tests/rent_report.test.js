import { describe, it, expect, vi, afterEach } from 'vitest';
import request from 'supertest';
import { createMockChain } from './utils';
const { buildReport } = require('../routes/rent-report');
const app = require('../index');

const p = (owner, city, bedrooms, rent, extra = {}) => ({ owner_id: owner, city, province: 'AB', bedrooms, rent, ...extra });

describe('buildReport', () => {
    it('publishes a figure only with enough rentals from enough landlords', () => {
        const report = buildReport([
            // Calgary 1-bed: 3 rentals, 2 landlords -> published
            p('a', 'Calgary', 1, 1500), p('a', 'calgary ', 1, 1700), p('b', 'CALGARY', 1, 1600),
            // Calgary 2-bed: 3 rentals but one landlord -> hidden
            p('c', 'Calgary', 2, 2000), p('c', 'Calgary', 2, 2100), p('c', 'Calgary', 2, 2200),
            // Edmonton: only 2 rentals -> city hidden entirely
            p('d', 'Edmonton', 1, 1200), p('e', 'Edmonton', 1, 1300),
        ]);
        const calgary = report.cities.find((c) => c.city === 'Calgary');
        expect(calgary.byBedrooms['1']).toEqual({ average: 1600, median: 1600, listings: 3 });
        expect(calgary.byBedrooms['2']).toBeUndefined();
        expect(calgary.overall.listings).toBe(6);
        expect(report.cities.find((c) => c.city === 'Edmonton')).toBeUndefined();
        expect(report.totalListings).toBe(8);
    });

    it('never exposes owners, ids or addresses', () => {
        const rows = [p('a', 'Calgary', 1, 1500, { id: 'x', address: '1 Main St' }), p('b', 'Calgary', 1, 1600), p('c', 'Calgary', 1, 1700)];
        const json = JSON.stringify(buildReport(rows));
        for (const secret of ['"a"', '1 Main St', '"x"', 'owner']) expect(json).not.toContain(secret);
    });

    it('buckets studios, rooms and 4+ bedrooms and skips implausible rents', () => {
        const rows = [
            ...['a', 'b', 'c'].map((o) => p(o, 'Calgary', 0, 1200)),
            ...['a', 'b', 'c'].map((o) => p(o, 'Calgary', 2, 800, { rental_strategy: 'room_wise' })),
            ...['a', 'b', 'c'].map((o) => p(o, 'Calgary', 5, 3500)),
            p('a', 'Calgary', 1, 15), p('b', 'Calgary', 1, 150000),
        ];
        const { byBedrooms } = buildReport(rows).cities[0];
        expect(Object.keys(byBedrooms).sort()).toEqual(['4+', 'room', 'studio']);
        expect(buildReport(rows).totalListings).toBe(9);
    });

    it('uses monthly_rent when rent is missing', () => {
        const rows = ['a', 'b', 'c'].map((o) => p(o, 'Calgary', 1, null, { monthly_rent: 1800 }));
        expect(buildReport(rows).national.byBedrooms['1'].average).toBe(1800);
    });
});

describe('GET /api/rent-report', () => {
    afterEach(() => vi.restoreAllMocks());

    it('is public and returns only aggregates', async () => {
        const supabaseLib = require('../lib/supabase');
        const rows = ['a', 'b', 'c'].map((o) => p(o, 'Calgary', 1, 1500));
        vi.spyOn(supabaseLib, 'createAdminClient').mockReturnValue({ from: () => createMockChain(rows) });
        const res = await request(app).get('/api/rent-report').set('Authorization', '');
        expect(res.status).toBe(200);
        expect(res.body.cities[0]).toMatchObject({ city: 'Calgary', province: 'AB' });
        expect(JSON.stringify(res.body)).not.toContain('owner');
    });
});
