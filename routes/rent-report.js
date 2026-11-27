/**
 * Public rent report: average asking rent by city and bedroom count,
 * built from properties landlords manage in RentPulse.
 *
 * Privacy: a figure is only published when it is based on at least
 * MIN_LISTINGS rentals from at least MIN_OWNERS different landlords,
 * so no single landlord's rent can be read off the report. Only
 * aggregates leave this route (no ids, addresses or owners).
 */
const express = require('express');
const router = express.Router();
const supabaseLib = require('../lib/supabase');
const { cacheService } = require('../lib/cache');

const MIN_LISTINGS = Number(process.env.RENT_REPORT_MIN_LISTINGS) || 3;
const MIN_OWNERS = Number(process.env.RENT_REPORT_MIN_OWNERS) || 2;
const CACHE_KEY = 'rent_report:v1';
const CACHE_SECONDS = 6 * 60 * 60;

// Ignore obviously bad entries (typos like 15 or 150000 per month).
const MIN_RENT = 200;
const MAX_RENT = 20000;

const BUCKETS = ['room', 'studio', '1', '2', '3', '4+'];

const titleCase = (s) => s.toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase());

const cityKey = (city, province) => {
    const c = (city || '').trim().replace(/\s+/g, ' ');
    if (!c) return null;
    return { key: `${c.toLowerCase()}|${(province || '').trim().toLowerCase()}`, city: titleCase(c), province: (province || '').trim().toUpperCase() };
};

const bucketOf = (p) => {
    if (p.rental_strategy === 'room_wise') return 'room';
    const beds = Number(p.bedrooms);
    if (!Number.isFinite(beds) || beds < 0) return null;
    if (beds === 0) return 'studio';
    if (beds >= 4) return '4+';
    return String(Math.round(beds));
};

const median = (values) => {
    const s = [...values].sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

/** Summarise a list of {rent, owner} rows, or null if too few to publish. */
const summarise = (rows) => {
    const owners = new Set(rows.map((r) => r.owner));
    if (rows.length < MIN_LISTINGS || owners.size < MIN_OWNERS) return null;
    const rents = rows.map((r) => r.rent);
    return {
        average: Math.round(rents.reduce((a, b) => a + b, 0) / rents.length),
        median: Math.round(median(rents)),
        listings: rows.length,
    };
};

/** Pure aggregation, exported for tests. */
function buildReport(properties) {
    const cities = new Map();
    const national = Object.fromEntries(BUCKETS.map((b) => [b, []]));
    let used = 0;

    for (const p of properties) {
        const rent = Number(p.rent ?? p.monthly_rent);
        if (!Number.isFinite(rent) || rent < MIN_RENT || rent > MAX_RENT) continue;
        const bucket = bucketOf(p);
        const place = cityKey(p.city, p.province);
        if (!bucket || !place) continue;
        used += 1;
        const row = { rent, owner: p.owner_id };
        national[bucket].push(row);
        if (!cities.has(place.key)) cities.set(place.key, { city: place.city, province: place.province, rows: Object.fromEntries(BUCKETS.map((b) => [b, []])) });
        cities.get(place.key).rows[bucket].push(row);
    }

    const cityReports = [...cities.values()]
        .map(({ city, province, rows }) => {
            const byBedrooms = {};
            for (const b of BUCKETS) {
                const s = summarise(rows[b]);
                if (s) byBedrooms[b] = s;
            }
            return { city, province, overall: summarise(Object.values(rows).flat()), byBedrooms };
        })
        .filter((c) => c.overall)
        .sort((a, b) => b.overall.listings - a.overall.listings || a.city.localeCompare(b.city));

    const nationalByBedrooms = {};
    for (const b of BUCKETS) {
        const s = summarise(national[b]);
        if (s) nationalByBedrooms[b] = s;
    }

    return {
        generatedAt: new Date().toISOString(),
        currency: 'CAD',
        buckets: BUCKETS,
        thresholds: { minListings: MIN_LISTINGS, minLandlords: MIN_OWNERS },
        totalListings: used,
        national: { overall: summarise(Object.values(national).flat()), byBedrooms: nationalByBedrooms },
        cities: cityReports,
    };
}

router.get('/', async (req, res) => {
    try {
        const cached = await cacheService.get(CACHE_KEY);
        if (cached) return res.json(cached);

        const admin = supabaseLib.createAdminClient();
        const { data, error } = await admin
            .from('properties')
            .select('owner_id, city, province, bedrooms, rent, monthly_rent, rental_strategy, status')
            .neq('status', 'archived')
            .limit(20000);
        if (error) throw error;

        const report = buildReport(data || []);
        await cacheService.set(CACHE_KEY, report, CACHE_SECONDS);
        res.set('Cache-Control', 'public, max-age=900');
        res.json(report);
    } catch (error) {
        console.error('Rent report error:', error.message);
        res.status(500).json({ error: 'Could not build the rent report' });
    }
});

module.exports = router;
module.exports.buildReport = buildReport;
