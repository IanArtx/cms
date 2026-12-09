// ============================================================
// PUPPETEER SETTINGS (v1.91.0)
// Keep the headless Chrome that makes PDFs INSIDE the project folder
// (cms/.cache/puppeteer) instead of the home folder. On Render the home
// folder's cache is not kept after the build, so online every PDF
// (worksheet, annual pack, certificates, reports) failed with
// "Something went wrong" while Excel files worked.
// Build command (render.yaml): npm install && npx puppeteer browsers install chrome
// On your own computer, run once in cms:  npx puppeteer browsers install chrome
// ============================================================
const { join } = require('path');

module.exports = {
    cacheDirectory: join(__dirname, '.cache', 'puppeteer'),
};
