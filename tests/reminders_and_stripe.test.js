import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { createMockChain } from './utils';
const { supabase } = require('../lib/supabase');
const { normalizePhone, isSmsConfigured } = require('../lib/sms');
const { getPeriodEnd, getPlanId, getInvoiceSubscriptionId } = require('../lib/stripe-helpers');
const app = require('../index');

// Never send real messages from tests: skip provider-reaching tests when credentials are configured.
const smsConfigured = isSmsConfigured();
const emailConfigured = Boolean(process.env.BREVO_SMTP_USERNAME && process.env.BREVO_SMTP_PASSWORD);

// The mocked auth middleware logs in as this user (see tests/setup.js).
const OWN_TENANTS = [
    { id: 't1', owner_id: 'db70b6f1-f409-4d0f-be34-0535a151d82d', name: 'Ann', email: 'ann@example.com', phone: '(709) 555-1234', status: 'active' },
    { id: 't2', owner_id: 'db70b6f1-f409-4d0f-be34-0535a151d82d', name: 'Bob', email: 'bob@example.com', phone: null, status: 'active' },
];

describe('POST /api/reminders/send', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        vi.spyOn(supabase, 'from').mockImplementation(() => createMockChain(OWN_TENANTS));
    });
    afterEach(() => vi.restoreAllMocks());

    const send = (body) => request(app).post('/api/reminders/send').send(body);

    it('only looks up the logged-in landlord\'s tenants', async () => {
        const chain = createMockChain(OWN_TENANTS);
        supabase.from.mockReturnValue(chain);
        await send({ tenantId: 't1', channel: 'sms', message: 'hi' });
        expect(supabase.from).toHaveBeenCalledWith('tenants');
        expect(chain.eq).toHaveBeenCalledWith('owner_id', 'db70b6f1-f409-4d0f-be34-0535a151d82d');
    });

    it('rejects a tenant that is not the landlord\'s', async () => {
        const res = await send({ tenantId: 'someone-else', channel: 'sms', message: 'hi' });
        expect(res.status).toBe(403);
    });

    it('rejects SMS to a number that is not one of the landlord\'s tenants', async () => {
        const res = await send({ to: '+1 202 555 0100', message: 'hi' });
        expect(res.status).toBe(403);
    });

    it('rejects email to an address that is not the landlord or their tenant', async () => {
        const res = await send({ to: 'stranger@example.com', message: 'hi' });
        expect(res.status).toBe(403);
    });

    it.skipIf(smsConfigured)('reaches the SMS provider for an own tenant (by id, or by phone in any format)', async () => {
        for (const body of [{ tenantId: 't1', channel: 'sms', message: 'hi' }, { to: '709-555-1234', message: 'hi' }]) {
            const res = await send(body);
            // Twilio is not configured in tests, so a permitted send fails at the provider.
            expect(res.status).toBe(502);
            expect(res.body.error).toMatch(/SMS is not configured/);
        }
    });

    it.skipIf(emailConfigured)('reaches the email provider for the landlord\'s own address and for a tenant', async () => {
        for (const body of [{ to: 'TEST@example.com', message: 'hi' }, { tenantId: 't2', channel: 'email', message: 'hi' }]) {
            const res = await send(body);
            expect(res.status).toBe(502);
            expect(res.body.error).toMatch(/SMTP credentials missing/);
        }
    });

    it('validates the request', async () => {
        expect((await send({ tenantId: 't1', channel: 'sms' })).status).toBe(400);
        expect((await send({ message: 'hi' })).status).toBe(400);
        expect((await send({ tenantId: 't1', channel: 'fax', message: 'hi' })).status).toBe(400);
        expect((await send({ tenantId: 't2', channel: 'sms', message: 'hi' })).body.error).toMatch(/no valid phone/);
        expect((await send({ tenantId: 't1', channel: 'sms', message: 'x'.repeat(1601) })).status).toBe(400);
    });
});

describe('GET /api/reminders/rotation', () => {
    afterEach(() => vi.restoreAllMocks());

    it('picks from the logged-in landlord\'s tenants only', async () => {
        const chain = createMockChain(OWN_TENANTS);
        vi.spyOn(supabase, 'from').mockReturnValue(chain);
        const res = await request(app).get('/api/reminders/rotation');
        expect(res.status).toBe(200);
        expect(['t1', 't2']).toContain(res.body.data.id);
        expect(chain.eq).toHaveBeenCalledWith('owner_id', 'db70b6f1-f409-4d0f-be34-0535a151d82d');
    });
});

describe('normalizePhone', () => {
    it.each([
        ['(709) 555-1234', '+17095551234'],
        ['1-709-555-1234', '+17095551234'],
        ['+44 20 7946 0958', '+442079460958'],
        ['555-1234', null],
        ['', null],
        [undefined, null],
    ])('%s -> %s', (input, expected) => {
        expect(normalizePhone(input)).toBe(expected);
    });
});

describe('Stripe helpers (API 2025+ and older shapes)', () => {
    const newSub = { metadata: {}, items: { data: [{ current_period_end: 1767225600, price: { metadata: { planId: 'growth' } } }] } };
    const oldSub = { current_period_end: 1767225600, plan: { metadata: { planId: 'pro' } } };

    it('reads the billing period end from the item, or the old top-level field', () => {
        expect(getPeriodEnd(newSub).toISOString()).toBe('2026-01-01T00:00:00.000Z');
        expect(getPeriodEnd(oldSub).toISOString()).toBe('2026-01-01T00:00:00.000Z');
        expect(getPeriodEnd({})).toBeNull();
    });

    it('reads the plan from subscription, price or legacy plan metadata', () => {
        expect(getPlanId({ ...newSub, metadata: { planId: 'starter' } })).toBe('starter');
        expect(getPlanId(newSub)).toBe('growth');
        expect(getPlanId(oldSub)).toBe('pro');
        expect(getPlanId({})).toBeNull();
    });

    it('reads an invoice\'s subscription id from the new or old location', () => {
        expect(getInvoiceSubscriptionId({ parent: { subscription_details: { subscription: 'sub_new' } } })).toBe('sub_new');
        expect(getInvoiceSubscriptionId({ subscription: 'sub_old' })).toBe('sub_old');
        expect(getInvoiceSubscriptionId({ subscription: { id: 'sub_obj' } })).toBe('sub_obj');
        expect(getInvoiceSubscriptionId({})).toBeNull();
    });
});

describe('POST /api/subscription/create-checkout-session', () => {
    it('requires a priceId and ignores a client-supplied planId', async () => {
        expect((await request(app).post('/api/subscription/create-checkout-session').send({ planId: 'pro' })).status).toBe(400);
        // Without a Stripe key the price cannot be looked up, so it is rejected rather than trusted.
        const res = await request(app).post('/api/subscription/create-checkout-session').send({ priceId: 'price_x', planId: 'pro' });
        expect(res.status).toBe(400);
    });
});
