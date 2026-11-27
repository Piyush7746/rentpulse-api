const express = require('express');
const cors = require('cors');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
require('dotenv').config();
const cron = require('node-cron');
// Only load .env.local if we are NOT in explicit live mode
if (process.env.STRIPE_MODE !== 'live') {
    require('dotenv').config({ path: path.join(__dirname, '.env.local'), override: true });
}


const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: process.env.FRONTEND_URL || "*", // Fallback to * for dev
        methods: ["GET", "POST"]
    }
});

// Make io accessible in routes
app.set('io', io);

// Socket connection logging
io.on('connection', (socket) => {
    console.log('Client connected:', socket.id);
    socket.on('disconnect', () => {
        console.log('Client disconnected:', socket.id);
    });
});

const PORT = process.env.PORT || 3001;

// Middleware
app.use(cors({
    origin: '*', // For now, you can restrict this to FRONTEND_URL later
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));

// Webhook route needs raw body, mount it BEFORE body parsers
const webhookRoutes = require('./routes/webhook');
app.use('/api/webhook', webhookRoutes);

app.use(express.json());

// Import Middleware
const authMiddleware = require('./middleware/auth');
const subscriptionMiddleware = require('./middleware/subscriptionMiddleware');

// Routes Placeholder
app.get('/', (req, res) => {
    res.json({ message: 'RentPulse API is running' });
});

// Import Routes
const authRoutes = require('./routes/auth');
const propertiesRoutes = require('./routes/properties');
const tenantsRoutes = require('./routes/tenants');
const leasesRoutes = require('./routes/leases');
const paymentsRoutes = require('./routes/payments');
const maintenanceRoutes = require('./routes/maintenance');
const documentsRoutes = require('./routes/documents');
const applicationsRoutes = require('./routes/applications');
const { router: subscriptionRoutes } = require('./routes/subscription');
const historyRoutes = require('./routes/history');
const expensesRoutes = require('./routes/expenses');
const contactRoutes = require('./routes/contact');
const taxRoutes = require('./routes/tax');
const { router: remindersRoutes, getTenantOnDuty } = require('./routes/reminders');
const { supabase: adminSupabase } = require('./lib/supabase');
const { sendSMS } = require('./lib/sms');

// Public Routes
app.use('/api/auth', authRoutes);

// Protected Routes
app.use('/api/properties', (req, res, next) => {
    if (req.path === '/public') return next();
    authMiddleware(req, res, next);
}, propertiesRoutes);
app.use('/api/contact', contactRoutes);
// Public: anonymised average rents (no auth)
app.use('/api/rent-report', require('./routes/rent-report'));

// Protected Routes
app.use('/api/tenants', authMiddleware, subscriptionMiddleware, tenantsRoutes);
app.use('/api/leases', (req, res, next) => {
    if (req.path.startsWith('/public')) return next();
    authMiddleware(req, res, next);
}, (req, res, next) => {
    if (req.path.startsWith('/public')) return next();
    subscriptionMiddleware(req, res, next);
}, leasesRoutes);
app.use('/api/payments', authMiddleware, subscriptionMiddleware, paymentsRoutes);
app.use('/api/maintenance', authMiddleware, subscriptionMiddleware, maintenanceRoutes);
app.use('/api/documents', authMiddleware, subscriptionMiddleware, documentsRoutes);
app.use('/api/applications', (req, res, next) => {
    if (req.path === '/public') return next();
    authMiddleware(req, res, next);
}, subscriptionMiddleware, applicationsRoutes);
app.use('/api/history', authMiddleware, subscriptionMiddleware, historyRoutes);
app.use('/api/expenses', authMiddleware, subscriptionMiddleware, expensesRoutes);
app.use('/api/tax', authMiddleware, subscriptionMiddleware, taxRoutes);
app.use('/api/tenant', authMiddleware, subscriptionMiddleware, require('./routes/tenant'));
app.use('/api/rent-payment', authMiddleware, require('./routes/rent-payment'));
app.use('/api/subscription', authMiddleware, subscriptionRoutes);
app.use('/api/suggestions', authMiddleware, require('./routes/suggestions'));
app.use('/api/reminders', authMiddleware, subscriptionMiddleware, remindersRoutes);

app.get('/health', (req, res) => {
    res.json({ status: 'ok' });
});

// Weekly chore reminder SMS (Thursdays 6:00 PM). Opt-in: set CHORE_REMINDER_SMS_ENABLED=true.
// Each landlord's tenant on duty (rotating weekly among that landlord's active tenants) gets one text.
if (process.env.CHORE_REMINDER_SMS_ENABLED === 'true') {
    cron.schedule('0 18 * * 4', async () => {
        console.log('[Cron] Running weekly chore reminder job...');
        try {
            const { data: rows, error } = await adminSupabase
                .from('tenants')
                .select('owner_id')
                .neq('status', 'past');
            if (error) throw new Error(error.message);

            const ownerIds = [...new Set((rows || []).map(r => r.owner_id).filter(Boolean))];
            for (const ownerId of ownerIds) {
                const tenant = await getTenantOnDuty(ownerId);
                if (!tenant?.phone) continue;
                const message = `Hi ${tenant.name}, just a friendly reminder that it's your turn for house chores this week! Please clean the common area and remember tomorrow is garbage collection.`;
                const result = await sendSMS(tenant.phone, message);
                if (!result.success) console.error(`[Cron] Chore SMS failed for tenant ${tenant.id}: ${result.error}`);
            }
        } catch (error) {
            console.error('[Cron] Error running weekly chore reminder:', error.message);
        }
    });
}

if (require.main === module) {
    server.listen(PORT, () => {
        console.log(`Server running on port ${PORT}`);
        const stripeKey = process.env.STRIPE_SECRET_KEY || '';
        console.log(`Stripe Mode: ${!stripeKey ? 'NOT CONFIGURED' : stripeKey.includes('_test_') ? 'TEST' : 'LIVE'}`);
    });
}

module.exports = app;
