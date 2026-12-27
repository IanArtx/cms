// ============================================================
// BACKUPS: THE DOCUMENTS AND FILES (v1.102.0)
// Every stored file: documents in folders by category and year, under the
// reference and title they have in the system; all other files (logo,
// stamps, photos, signatures, receipts) under "6 Company and settings".
//
// A document the system made itself has no file: the page draws it when
// somebody opens it. The backup asks the system's own page to draw it once
// more and keeps it as a web page file with its pictures inside, so it can
// be opened with any browser, also without this system.
// ============================================================
const crypto = require('crypto');
const path = require('path');
const { query } = require('../../config/database');
const storage = require('../storageService');
const logger = require('../../config/logger');
const { clean } = require('./readable');

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.gif': 'image/gif', '.pdf': 'application/pdf' };

const list = async () => {
    const docs = (await query(`
        SELECT d.id, d.title, d.document_type, d.file_path, d.file_name, d.mime_type, d.template_data, d.fully_signed, d.unused_status, d.created_at, r.reference_code, r.public_id,
               COALESCE(p.full_path, 'Without a category') AS folder, to_char(d.created_at AT TIME ZONE 'Africa/Kampala', 'YYYY') AS year
        FROM documents d LEFT JOIN references_registry r ON r.id = d.reference_id LEFT JOIN category_paths p ON p.category_id = d.category_id ORDER BY d.id`)).rows;
    const seen = new Set();
    return docs.map((d) => {
        const folder = ['5 Documents', ...String(d.folder).split(/\s*(?:›|>|\/)\s*/).filter(Boolean).map((x) => clean(x, 60)), d.year || 'No year'].join('/');
        const ext = d.file_path ? (path.extname(d.file_name || '') || path.extname(d.file_path) || '') : '.html';
        const base = `${folder}/${clean(`${d.reference_code || `No ${d.id}`} ${d.title}`.replace(new RegExp(`${ext.replace('.', '\\.')}$`, 'i'), ''), 110)}`;
        let name = `${base}${ext.toLowerCase()}`; let i = 2;
        while (seen.has(name.toLowerCase())) name = `${base} (${i++})${ext.toLowerCase()}`;
        seen.add(name.toLowerCase());
        return { ...d, key: storage.toKey(d.file_path), name };
    });
};
const otherKeys = async (docs) => {
    const have = new Set(docs.map((d) => d.key).filter(Boolean));
    return (await storage.listKeys('')).map((k) => k.replace(/^\/+/, '')).filter((k) => k && !have.has(k) && !/(^|\/)\.gitkeep$/.test(k)).sort();
};

// ---- drawing the documents the system made -------------------------------
const inside = async (html, cache, page) => {
    const keys = [...new Set([...html.matchAll(/["'(](?:https?:\/\/[^"'()\s]+)?\/uploads\/([^"'()\s?]+)[^"'()\s]*["')]/g)].map((m) => m[1]))];
    let out = html;
    for (const k of keys) {
        const key = decodeURIComponent(k);
        if (!cache.has(key)) { const b = await storage.readBuffer(key).catch(() => null); cache.set(key, b ? `data:${TYPES[path.extname(key).toLowerCase()] || 'application/octet-stream'};base64,${b.toString('base64')}` : null); }
        const data = cache.get(key);
        if (data) out = out.replace(new RegExp(`(?:https?:\\/\\/[^"'()\\s]+)?\\/uploads\\/${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^"'()\\s]*`, 'g'), data);
    }
    // pictures of the system's own page, such as /logo.png; a big one is made smaller, because every document carries it
    for (const m of new Set([...out.matchAll(/\ssrc="(\/[^/"][^"]*)"/g)].map((x) => x[1]))) {
        if (!cache.has(m)) cache.set(m, await page.evaluate(async (u) => { const r = await fetch(u); const b = await r.blob(); if (!r.ok || !b.type.startsWith('image/')) return null; if (b.size > 20000 && b.type !== 'image/svg+xml') { const i = await createImageBitmap(b); const k = Math.min(1, 240 / Math.max(i.width, i.height)); const c = document.createElement('canvas'); c.width = Math.round(i.width * k); c.height = Math.round(i.height * k); const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(i, 0, 0, c.width, c.height); return c.toDataURL('image/png'); } return new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = () => ok(null); f.readAsDataURL(b); }); }, m).catch(() => null));
        if (cache.get(m)) out = out.split(`src="${m}"`).join(`src="${cache.get(m)}"`);
    }
    return out;
};
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const rows = (o) => (o && typeof o === 'object' ? `<table>${Object.entries(o).map(([k, v]) => `<tr><th>${esc(Array.isArray(o) ? Number(k) + 1 : k.replace(/_/g, ' '))}</th><td>${rows(v)}</td></tr>`).join('')}</table>` : esc(o));
const plain = (d) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>${esc(d.title)}</title><style>body{font:14px/1.5 sans-serif;max-width:900px;margin:32px auto;padding:0 16px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccc;padding:5px 8px;text-align:left;vertical-align:top}th{width:30%}</style><h1>${esc(d.title)}</h1><p>${esc(d.reference_code)}. The content of the document, without its layout.</p>${rows(d.template_data || {})}</html>`;

const drawer = async () => {
    let browser = null; let page = null; let why = null; const cache = new Map();
    const base = process.env.BACKUP_PAGE_URL || process.env.FRONTEND_URL;
    try {
        const puppeteer = require('puppeteer');
        // one process only: the server of a small company has 512 MB, and Chrome would take most of it
        browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--no-zygote', '--single-process'] });
        page = await browser.newPage();
        await page.goto(`${String(base).replace(/\/$/, '')}/draw-documents`, { waitUntil: 'domcontentloaded', timeout: 90000 });
        await page.waitForFunction('typeof window.cmsDrawDocument === "function"', { timeout: 60000 });
    } catch (e) { why = String(e.message || e).split('\n')[0].slice(0, 200); logger.warn(`Backup: documents are kept without their layout: ${why}`); page = null; }
    return {
        why: () => why,
        draw: async (d) => {
            const { getSignatureStatus } = require('../signatureService'); const { getAppliedStamps } = require('../stampService');
            if (page && d.template_data) {
                try {
                    const signatures = await getSignatureStatus('DOCUMENT', d.id);
                    const stamps = d.fully_signed ? await getAppliedStamps('DOCUMENT', d.id) : null;
                    const html = await page.evaluate((x) => window.cmsDrawDocument(x), JSON.parse(JSON.stringify({ title: d.title, document_type: d.document_type, template_data: d.template_data, reference_code: d.reference_code, public_id: d.public_id, unused_status: d.unused_status, signatures, stamps })));
                    if (html) return { html: await inside(html, cache, page), drawn: true };
                } catch (e) { logger.warn(`Backup: ${d.reference_code} is kept without its layout: ${e.message}`); }
            }
            return { html: plain(d), drawn: false };
        },
        close: async () => { if (browser) await browser.close().catch(() => {}); },
    };
};
module.exports = { list, otherKeys, drawer, sha };
