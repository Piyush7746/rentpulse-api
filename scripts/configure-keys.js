/**
 * Interactive setup for Stripe and Twilio keys.
 *
 * Prompts for each key (secrets are typed hidden), checks it against the
 * provider's API, and writes it to the right .env file:
 *   API  RentPulse_API-main/.env.local : STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET,
 *                                        TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER
 *   UI   RentPulse-ui-main/.env        : VITE_STRIPE_PUBLISHABLE_KEY
 * Press Enter at any prompt to keep the current value (or skip).
 *
 * Run it in a real terminal:  node scripts/configure-keys.js
 */
const fs = require('fs');
const path = require('path');
const readline = require('readline');

const API_ENV = path.join(__dirname, '../.env.local');
const UI_ENV = path.join(__dirname, '../../RentPulse-ui-main/.env');

// ---------- .env helpers ----------
const readEnv = (file) => {
    const values = {};
    if (!fs.existsSync(file)) return values;
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
        const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
        if (m) values[m[1]] = m[2].trim();
    }
    return values;
};

const writeEnv = (file, updates) => {
    let content = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    for (const [key, value] of Object.entries(updates)) {
        const line = `${key}=${value}`;
        const re = new RegExp(`^${key}=.*$`, 'm');
        content = re.test(content) ? content.replace(re, line) : `${content.replace(/\n?$/, '\n')}${line}\n`;
    }
    fs.writeFileSync(file, content, { mode: 0o600 });
    fs.chmodSync(file, 0o600);
};

const mask = (value) => (value ? `${value.slice(0, 8)}…${value.slice(-4)}` : 'not set');

// ---------- prompts ----------
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
let muted = false;
rl._writeToOutput = (text) => {
    if (!muted) rl.output.write(text);
    else if (text.includes('\n') || text.includes('\r')) rl.output.write('\n');
    else rl.output.write('*'.repeat(text.length));
};

const ask = (question, { hidden = false } = {}) => new Promise((resolve) => {
    rl.question(question, (answer) => {
        muted = false;
        resolve(answer.trim());
    });
    muted = hidden;
});

/** Ask until the value is valid, or empty (keep current). */
async function askValid(label, { current, hidden, validate }) {
    for (;;) {
        const answer = await ask(`${label} [${current ? `current: ${mask(current)}` : 'not set'}; Enter to ${current ? 'keep' : 'skip'}]: `, { hidden });
        if (!answer) return current || '';
        const problem = validate ? validate(answer) : null;
        if (!problem) return answer;
        console.log(`  ✗ ${problem}`);
    }
}

// ---------- provider checks ----------
async function checkStripe(secretKey) {
    const stripe = require('stripe')(secretKey);
    const account = await stripe.accounts.retrieve();
    return account.settings?.dashboard?.display_name || account.business_profile?.name || account.email || account.id;
}

async function checkTwilio(sid, token, phone) {
    const client = require('twilio')(sid, token);
    const account = await client.api.v2010.accounts(sid).fetch();
    const numbers = await client.incomingPhoneNumbers.list({ phoneNumber: phone, limit: 1 });
    return { name: account.friendlyName, type: account.type, ownsNumber: numbers.length > 0 };
}

// ---------- main ----------
async function main() {
    if (!process.stdin.isTTY) {
        console.error('Run this in an interactive terminal: node scripts/configure-keys.js');
        process.exit(1);
    }
    const api = readEnv(API_ENV);
    const ui = readEnv(UI_ENV);
    const apiUpdates = {};
    const uiUpdates = {};

    console.log('\nRentPulse key setup. Secrets are hidden while you type (shown as *).');
    console.log(`Writes to:\n  ${API_ENV}\n  ${UI_ENV}\n`);

    // --- Stripe ---
    console.log('── Stripe ── (dashboard.stripe.com → Developers → API keys; use Test mode)');
    const secretKey = await askValid('Stripe secret key (sk_test_…)', {
        current: api.STRIPE_SECRET_KEY, hidden: true,
        validate: (v) => /^(sk|rk)_(test|live)_[A-Za-z0-9]+$/.test(v) ? null : 'Expected a key starting with sk_test_ (or rk_test_)',
    });
    if (secretKey) {
        if (secretKey.includes('_live_')) {
            const ok = await ask('  ⚠ That is a LIVE key: real charges. Use it anyway? (yes/no): ');
            if (ok.toLowerCase() !== 'yes') { console.log('  Skipped Stripe secret key.'); }
            else apiUpdates.STRIPE_SECRET_KEY = secretKey;
        } else apiUpdates.STRIPE_SECRET_KEY = secretKey;
        if (apiUpdates.STRIPE_SECRET_KEY) {
            try {
                console.log(`  ✓ Stripe key works (account: ${await checkStripe(secretKey)})`);
            } catch (e) {
                console.log(`  ✗ Stripe rejected the key: ${e.message}. Saving it anyway; re-run to fix.`);
            }
        }
    }

    const secretMode = (apiUpdates.STRIPE_SECRET_KEY || '').includes('_live_') ? 'live' : 'test';
    const publishable = await askValid('Stripe publishable key (pk_test_…)', {
        current: ui.VITE_STRIPE_PUBLISHABLE_KEY, hidden: false,
        validate: (v) => {
            if (!/^pk_(test|live)_[A-Za-z0-9]+$/.test(v)) return 'Expected a key starting with pk_test_';
            if (secretKey && !v.startsWith(`pk_${secretMode}_`)) return `Mode mismatch: the secret key is ${secretMode}, so use pk_${secretMode}_…`;
            return null;
        },
    });
    if (publishable) uiUpdates.VITE_STRIPE_PUBLISHABLE_KEY = publishable;

    console.log('  Webhook secret: run `stripe listen --forward-to localhost:3001/api/webhook` in another terminal; it prints whsec_…');
    const webhookSecret = await askValid('Stripe webhook signing secret (whsec_…)', {
        current: api.STRIPE_WEBHOOK_SECRET, hidden: true,
        validate: (v) => /^whsec_[A-Za-z0-9]+$/.test(v) ? null : 'Expected a value starting with whsec_',
    });
    if (webhookSecret) apiUpdates.STRIPE_WEBHOOK_SECRET = webhookSecret;

    // --- Twilio ---
    console.log('\n── Twilio ── (console.twilio.com → Account info)');
    const sid = await askValid('Twilio Account SID (AC…)', {
        current: api.TWILIO_ACCOUNT_SID, hidden: false,
        validate: (v) => /^AC[a-f0-9]{32}$/i.test(v) ? null : 'Expected "AC" followed by 32 hex characters',
    });
    const token = await askValid('Twilio Auth Token', {
        current: api.TWILIO_AUTH_TOKEN, hidden: true,
        validate: (v) => /^[a-f0-9]{32}$/i.test(v) ? null : 'Expected 32 hex characters',
    });
    const phone = await askValid('Twilio phone number (E.164, e.g. +17095551234)', {
        current: api.TWILIO_PHONE_NUMBER, hidden: false,
        validate: (v) => /^\+[1-9]\d{7,14}$/.test(v) ? null : 'Expected + then country code and number, no spaces',
    });
    if (sid) apiUpdates.TWILIO_ACCOUNT_SID = sid;
    if (token) apiUpdates.TWILIO_AUTH_TOKEN = token;
    if (phone) apiUpdates.TWILIO_PHONE_NUMBER = phone;
    if (sid && token && phone) {
        try {
            const info = await checkTwilio(sid, token, phone);
            console.log(`  ✓ Twilio credentials work (account: ${info.name}, ${info.type})`);
            if (!info.ownsNumber) console.log(`  ⚠ ${phone} is not a number on this Twilio account; SMS will fail until it is.`);
            if (info.type === 'Trial') console.log('  ℹ Trial account: you can only text numbers verified in the Twilio console.');
        } catch (e) {
            console.log(`  ✗ Twilio rejected the credentials: ${e.message}. Saving anyway; re-run to fix.`);
        }
    }

    // --- Save ---
    const apiKeys = Object.keys(apiUpdates).filter((k) => apiUpdates[k] !== api[k]);
    const uiKeys = Object.keys(uiUpdates).filter((k) => uiUpdates[k] !== ui[k]);
    if (apiKeys.length) writeEnv(API_ENV, Object.fromEntries(apiKeys.map((k) => [k, apiUpdates[k]])));
    if (uiKeys.length) writeEnv(UI_ENV, Object.fromEntries(uiKeys.map((k) => [k, uiUpdates[k]])));

    console.log('\nSaved:');
    console.log(`  API .env.local: ${apiKeys.length ? apiKeys.join(', ') : 'no changes'}`);
    console.log(`  UI  .env:       ${uiKeys.length ? uiKeys.join(', ') : 'no changes'}`);
    console.log('\nDone. Go back to Claude and say "done".');
    rl.close();
}

main().catch((e) => {
    console.error('Setup failed:', e.message);
    rl.close();
    process.exit(1);
});
