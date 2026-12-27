// ============================================================
// SERVER ENTRY POINT
// Configures Express, registers all middleware and routes,
// and starts listening for requests.
// ============================================================

require('dotenv').config();

const express = require('express');
const helmet  = require('helmet');
const cors    = require('cors');
const rateLimit = require('express-rate-limit');
const path    = require('path');
const fs      = require('fs');

const logger             = require('./src/config/logger');
const { checkConnection } = require('./src/config/database');
const { verifyEmailConnection } = require('./src/config/email');
const { globalErrorHandler, createError } = require('./src/utils/errors');
const { streamInline, isS3Configured } = require('./src/services/storageService');

// ============================================================
// INITIALISE EXPRESS
// ============================================================
const app = express();

// v1.86.0 — the app runs behind Render's proxy, which passes the visitor's
// real address in X-Forwarded-For. Trusting exactly that one hop makes
// req.ip the visitor's address (kept as an account's "registered from" IP,
// and used by the rate limits — without it every visitor looked like the
// same proxy address and shared one allowance). Only the hop Render adds is
// trusted, so a visitor cannot fake their address. TRUST_PROXY_HOPS can
// change the number of hops; 0 switches it off.
app.set('trust proxy', parseInt(process.env.TRUST_PROXY_HOPS ?? '1', 10) || false);

// ============================================================
// SECURITY MIDDLEWARE
// These run on every request before routes are evaluated.
// ============================================================

// Helmet sets secure HTTP headers (prevents common web attacks)
app.use(helmet());

// CORS — defines which frontend origins can call this API
//
// FRONTEND_URL is the site's "real" address — also used elsewhere (e.g.
// authService.js's password-reset/verify-email links), so it should be
// whatever address you want members to actually see and click.
//
// EXTRA_ORIGINS (optional, added v1.32.2) is a comma-separated list of
// any OTHER addresses that should also be allowed to call this API — for
// example, the service's own onrender.com URL, kept as a working fallback
// once a custom domain is in place (DNS can take time to propagate, and
// it's handy to still be able to load the onrender.com address directly
// for testing). Leave it unset and nothing changes from before.
const allowedOrigins = [
    process.env.FRONTEND_URL || 'http://localhost:3000',
    ...(process.env.EXTRA_ORIGINS
        ? process.env.EXTRA_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean)
        : []),
];

app.use(cors({
    origin: (origin, callback) => {
        // No Origin header at all (server-to-server calls, curl, the
        // Render health check) — always allow, nothing to check against.
        if (!origin || allowedOrigins.includes(origin)) {
            return callback(null, true);
        }
        return callback(new Error('Not allowed by CORS'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Put-Back-Key'],
    // v1.86.1 — lets the page read a download's file name (register of members)
    exposedHeaders: ['Content-Disposition'],
}));

// Rate limits are much looser in development so page reloads and repeated
// login attempts while testing don't lock you out. Production keeps the
// strict limits — this only relaxes things when NODE_ENV=development.
const isDev = process.env.NODE_ENV !== 'production';

// Global rate limiter — prevents brute-force and DDoS
// Production: 200 requests per IP per 15 minutes across all endpoints
// Development: 5000 — effectively won't trip during normal testing
//
// v1.35.2 — FIXED: this was also catching Render's own /health check
// requests. Render pings /health repeatedly as a liveness probe; once
// enough of those (plus whatever else shares that IP) crossed 200 in
// a 15-minute window, /health itself started returning 429, which
// Render's platform reads as "this instance is unresponsive" and
// restarts it — a clean, error-free restart from the app's own
// perspective, since nothing was actually wrong, which is exactly why
// this was so hard to spot from the app logs alone (Section 5.9,
// 22.6, 7.2 CMS_BIBLE.md). /health is now explicitly excluded from
// this limiter — it's an infrastructure liveness probe, not user
// traffic, and should never be capable of tripping a DDoS guard.
const globalLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: isDev ? 5000 : 200,
    message: { success: false, message: 'Too many requests. Please try again later.' },
    standardHeaders: true,
    legacyHeaders: false,
    // v1.74.0 — the maintenance status check is asked every 30 s by
    // every open page and is cached server-side; it must never be what
    // uses up a person's allowance.
    // v1.102.0 — a backup put back comes in many parts, each with the key of
    // the server; wrong keys are counted on their own (restoreService).
    skip: (req) => req.path === '/health' || req.path === '/api/maintenance/status' || req.path.startsWith('/api/put-back/'),
});
app.use(globalLimiter);

// Stricter rate limiter for authentication endpoints
// Production: 10 attempts per IP per 15 minutes
// Development: 200 — still catches a real runaway loop, but won't block
// you after a handful of test logins
// v1.100.0 — System health counts how often a sign-in was turned away (a number only)
const health = require('./src/services/systemHealthService');
const authLimiter = rateLimit({
    handler: (req, res, next, options) => { if (/login|2fa/i.test(req.path)) health.count('signins_blocked'); res.status(options.statusCode).json(options.message); },
    windowMs: 15 * 60 * 1000,
    max: isDev ? 200 : 10,
    message: { success: false, message: 'Too many login attempts. Please try again in 15 minutes.' },
    standardHeaders: true,
    legacyHeaders: false,
});

// v1.86.0 — creating accounts: at most 5 per IP per hour in production,
// so a script cannot fill the members list with fake sign-ups.
const registerLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: isDev ? 200 : 5,
    message: { success: false, message: 'Too many registrations from this connection. Please try again in an hour.' },
    standardHeaders: true,
    legacyHeaders: false,
});

// ============================================================
// BODY PARSING
// ============================================================
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// ============================================================
// UPLOADED FILE SERVING (v1.29.1, Section 4.34)
// Was a plain express.static('/uploads', ...) mount — now proxies
// through storageService instead, so it reads from Cloudflare R2 in
// production (where the disk is ephemeral) and transparently falls
// back to local disk when S3_* env vars aren't set (local dev).
// Every existing /uploads/<key> URL already stored in the database
// (photo_path, signature_path, logo_url, stamp/document/audit-report/
// receipt file_path columns) keeps resolving exactly as before — only
// how the bytes get fetched has changed, not the URL format.
// ============================================================
if (!isS3Configured) {
    // Local dev fallback only — makes sure the folder exists so
    // storageService's local-disk branch has somewhere to write.
    const uploadDir = process.env.UPLOAD_DIR || './uploads';
    fs.mkdirSync(uploadDir, { recursive: true });
}
// Express 5 (this project's version) requires a named wildcard —
// bare '*' throws "Missing parameter name" at startup under its
// path-to-regexp v6+ router. req.params.splat is an array of the
// matched segments, joined back into the full key.
app.get('/uploads/*splat', async (req, res) => {
    const key = Array.isArray(req.params.splat) ? req.params.splat.join('/') : req.params.splat;
    // Helmet (above) sets Cross-Origin-Resource-Policy: same-origin on every
    // response by default — a browser-enforced rule that blocks a DIFFERENT
    // origin from embedding this response as an <img>/<script>/<link> etc.
    // The frontend and backend are always separate origins on this two-service
    // Render setup, so without this override every <img src="/uploads/...">
    // (profile photos, signatures, company logo, stamps) silently fails to
    // render — the request never even reaches this handler's logs as an
    // error, since the browser blocks it client-side before painting it.
    // These files are intentionally public-style with no access-control
    // check of their own (see streamInline's comment in storageService.js),
    // so it's safe to explicitly mark them loadable cross-origin — this does
    // NOT loosen anything for the rest of the app, which still defaults to
    // same-origin (v1.32.3).
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    await streamInline(key, res);
});

// ============================================================
// HEALTH CHECK ENDPOINT
// Used by monitoring tools and load balancers
// ============================================================
app.get('/health', (req, res) => {
    res.json({
        success: true,
        status:  'OK',
        service: process.env.COMPANY_NAME || 'CMS',
        time:    new Date().toISOString(),
    });
});

// ============================================================
// API ROUTES
// All routes are versioned under /api
// ============================================================
// ============================================================
// MAINTENANCE MODE (v1.74.0) — must stay ABOVE every module's routes.
// /api/maintenance/status answers "is the system under maintenance?"
// for the app (no sign-in needed). The gate then turns away every
// non-Admin request with 503 while maintenance is on; it depends on
// nothing but the database pool, so it works whatever else is broken.
// ============================================================
app.use(health.measure); // v1.100.0 — how fast the system answers, and errors (numbers only)
app.use('/api/maintenance', require('./src/routes/maintenance'));
// v1.81.0 — app icons and the add-to-home-screen manifest, made from the
// company logo. Public and above the maintenance gate, so the icon never breaks.
app.use('/api/public/branding', require('./src/routes/publicBranding'));
app.use('/api', require('./src/middleware/maintenanceGate').maintenanceGate);

app.use('/api/auth/register', registerLimiter); // v1.86.0
app.use('/api/auth',        authLimiter,                    require('./src/routes/auth'));
app.use('/api/users',                                       require('./src/routes/users'));
app.use('/api/categories',                                  require('./src/routes/categories'));

// --- ROUTES TO BE ADDED IN SUBSEQUENT PARTS ---
app.use('/api/accounts',     require('./src/routes/accounts'));
// v1.98.2 — a change that ends (or re-opens) a project, capital goal, investment
// or fund files its final documentation (or puts it aside) right after
app.use(['/api/transactions', '/api/money-approvals', '/api/requisitions', '/api/investments', '/api/projects', '/api/mmf', '/api/capital-goals'],
    require('./src/middleware/lifecycleSync'));
app.use('/api/transactions', require('./src/routes/transactions'));
app.use('/api/transfers',    require('./src/routes/transfers'));
app.use('/api/grants',       require('./src/routes/grants'));
app.use('/api/loans',        require('./src/routes/loans'));
app.use('/api/investments',  require('./src/routes/investments'));
app.use('/api/projects',     require('./src/routes/projects')); // v1.85.0 — projects on their own or inside an investment
app.use('/api/mmf',          require('./src/routes/mmf'));
app.use('/api/capital-goals', require('./src/routes/capitalGoals'));
app.use('/api/statistics',   require('./src/routes/statistics')); // v1.99.0
app.use('/api/usage',        require('./src/routes/usage')); // v1.100.0 — which parts are used, totals only
app.use('/api/visual-manual', require('./src/routes/visualManual')); // v1.100.0 — the manual with pictures
app.use('/api/budget',       require('./src/routes/budget')); // v1.99.0 — the yearly budget
app.use('/api/lifecycle-reports', require('./src/routes/lifecycleReports')); // v1.98.2 — documentation of a project / goal / investment
app.use('/api/payment-acknowledgements', require('./src/routes/paymentAcknowledgements'));
app.use('/api/payment-confirmations', require('./src/routes/paymentConfirmations'));
app.use('/api/events',       require('./src/routes/events'));
app.use('/api/meetings',     require('./src/routes/meetings')); // v1.79.0 — AGM/EGM/board meetings & resolutions
app.use('/api/laws',         require('./src/routes/laws')); // v1.94.0 — the Acts cited, in versions
app.use('/api/esign-consent', require('./src/routes/esignConsent')); // v1.95.0 — consent to electronic signatures, renewed
app.use('/api/documents',    require('./src/routes/documents'));
app.use('/api/reports',      require('./src/routes/reports'));
app.use('/api/system', require('./src/routes/system'));
app.use('/api/dividends', require('./src/routes/dividends'));
app.use('/api/savings', require('./src/routes/savings'));
app.use('/api/side-fund', require('./src/routes/sideFund'));
app.use('/api/fines', require('./src/routes/fines'));
app.use('/api/deposits', require('./src/routes/deposits'));
app.use('/api/requisitions', require('./src/routes/requisitions'));
app.use('/api/settings', require('./src/routes/settings'));
app.use('/api/notifications', require('./src/routes/notifications'));
app.use('/api/drafts', require('./src/routes/drafts')); // v1.81.0 — unfinished forms kept per person
app.use('/api/viewer', require('./src/routes/viewer')); // v1.82.1 — document viewer: Save as PDF on phones
app.use('/api/shares', require('./src/routes/shares'));
app.use('/api/share-capital', require('./src/routes/shareCapital')); // v1.69.0
app.use('/api/tax', require('./src/routes/tax')); // v1.70.0
app.use('/api/money-approvals', require('./src/routes/moneyApprovals')); // v1.73.0 — held money entries
app.use('/api/exchange-rates', require('./src/routes/exchangeRates'));
app.use('/api/certificates', require('./src/routes/certificates'));
app.use('/api/search', require('./src/routes/search'));

app.use('/api/audit', require('./src/routes/audit'));
app.use('/api/access', require('./src/routes/access'));
app.use('/api/email-settings', require('./src/routes/emailSettings')); // v1.88.0 — which emails go out
app.use('/api/member-register', require('./src/routes/memberRegister')); // v1.86.1 — register of members and officers // v1.86.0 — access requests, invitations, blocked addresses
app.use('/api/staff-access', require('./src/routes/staffAccess'));
app.use('/api/service-fees', require('./src/routes/serviceFees'));
app.use('/api/backups', require('./src/routes/backups')); // v1.102.0 — backups made by the system
app.use('/api/put-back', require('./src/routes/putBack')); // v1.102.0 — a backup put back into a new, empty system

// ============================================================
// 404 HANDLER
// Catches any request that didn't match a route above
// ============================================================
app.use((req, res, next) => {
    next(createError.notFound(`Route not found: ${req.method} ${req.path}`));
});

// ============================================================
// GLOBAL ERROR HANDLER
// Must be the LAST middleware registered
// ============================================================
app.use(globalErrorHandler);

// ============================================================
// START SERVER
// ============================================================
const PORT = parseInt(process.env.PORT) || 5000;

const startServer = async () => {
    // Verify database connection before accepting requests
    const dbOk = await checkConnection();
    if (!dbOk) {
        // v1.74.0 — with MAINTENANCE_MODE=on the server still starts, so
        // members see the maintenance page instead of "site unavailable"
        // while the database is being worked on. Nothing else runs.
        if (require('./src/services/maintenanceService').envForced()) {
            logger.warn('Database not reachable — starting in MAINTENANCE MODE only (MAINTENANCE_MODE=on). Scheduled jobs not started.');
            app.listen(PORT, () => logger.info(`🛠  Server running in maintenance-only mode on port ${PORT}`));
            return;
        }
        logger.error('Cannot start server — database connection failed');
        process.exit(1);
    }

    // Verify email connection (non-fatal — server still starts)
    await verifyEmailConnection();

    // Start scheduled jobs
    const { startAllJobs } = require('./src/jobs/scheduler');
    startAllJobs();
    health.start(); // v1.100.0

    // v1.88.0 — turn the signatures already stored blue (once each), in the
    // background so the server starts at once
    setTimeout(() => {
        require('./src/services/signatureInkService').convertStored()
            .catch(err => logger.warn(`Blue signatures: ${err.message}`));
    }, 15000);

    // Start listening
    app.listen(PORT, () => {
        logger.info(`🚀 Server running on port ${PORT} in ${process.env.NODE_ENV} mode`);
        logger.info(`📋 Health check: http://localhost:${PORT}/health`);
    });
};

// Handle unhandled promise rejections (e.g. DB crashes mid-request)
process.on('unhandledRejection', (reason, promise) => {
    logger.error('Unhandled Promise Rejection:', { reason: reason?.message || reason });
});

// Handle uncaught exceptions
process.on('uncaughtException', (err) => {
    logger.error('Uncaught Exception — shutting down:', { error: err.message, stack: err.stack });
    process.exit(1);
});

startServer();

module.exports = app;
