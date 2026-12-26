// ============================================================
// AFTER A CHANGE (v1.98.2): is a project, capital goal, investment or
// fund ended (or open again) now? Then its final documentation is filed
// (or put aside). Runs after the answer has gone out, so a problem here
// can never stop the change itself; the nightly run catches what is left.
// Mounted in server.js on the addresses that can end one.
// ============================================================
module.exports = (req, res, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
        res.on('finish', () => {
            if (res.statusCode >= 200 && res.statusCode < 300 && req.user) {
                require('../services/lifecycleReportService').sync(req.user.id);
            }
        });
    }
    next();
};
