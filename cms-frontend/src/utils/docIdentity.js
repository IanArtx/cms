// ============================================================
// DOCUMENT IDENTITY — codes and QR code on every printed document
// (v1.92.0)
//
// Requested 9 Dec 2026: "i would like that the generated comment not
// appear on the document anymore for this makes it less formal and
// professional. We just adopt some codes and generated QR codes that can
// be rendered on the sides that are searchable in the system like most
// German documents and letters".
//
// What each document now carries, in the style of a German business
// letter (DIN 5008):
//   • an information block top right: Our reference · Document No. ·
//     Document ID · Date — instead of "Generated: … at …";
//   • a QR code beside it, which opens <app>/find/<code> — the system
//     then opens the record the document belongs to (after signing in,
//     and only for people allowed to see it);
//   • the same codes printed down the left margin of every page, with a
//     small QR code, so a loose page can always be traced;
//   • fold and punch marks on the left edge (fold at 105 mm and 210 mm,
//     punch mark at 148.5 mm), as on German letter paper.
//
// The codes are the ones the system already keeps for every record
// (references_registry): the reference code (e.g. DOC-MIN-202612-00004)
// and the short Document ID (e.g. K7RM2PQX9A — random, so it reveals
// nothing about how many records exist). Both can be typed into the
// search box at the top of the system.
// ============================================================

import QRCode from 'qrcode';

// The document being rendered right now (set by the page that opens a
// saved document, which knows its own reference and Document ID).
let CURRENT = null;

export const withDocIdentity = (identity, render) => {
    const before = CURRENT;
    CURRENT = identity && (identity.reference || identity.publicId) ? identity : null;
    try {
        return render();
    } finally {
        CURRENT = before;
    }
};
export const currentDocIdentity = () => CURRENT;

const origin = () => {
    try {
        return window.location.origin;
    } catch (_) {
        return '';
    }
};

// The address a QR code opens.
export const findUrl = (code) => `${origin()}/find/${encodeURIComponent(String(code || '').trim())}`;

// A QR code as an inline SVG (no files, no network — so it also prints in
// the server-made PDF). `size` is a CSS length.
const svgCache = new Map();
export const qrSvg = (text, size = '22mm', color = '#111') => {
    if (!text) return '';
    const key = `${text}|${size}|${color}`;
    if (svgCache.has(key)) return svgCache.get(key);
    let svg = '';
    try {
        const qr = QRCode.create(String(text), { errorCorrectionLevel: 'M' });
        const n = qr.modules.size;
        const d = qr.modules.data;
        const q = 2; // quiet zone, in modules
        let path = '';
        for (let y = 0; y < n; y++) {
            for (let x = 0; x < n; x++) {
                if (d[y * n + x]) path += `M${x + q} ${y + q}h1v1h-1z`;
            }
        }
        const w = n + q * 2;
        svg = `<svg class="qr" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${w}" width="${size}" height="${size}" shape-rendering="crispEdges" role="img" aria-label="QR code ${String(text).replace(/"/g, '')}"><rect width="${w}" height="${w}" fill="#fff"/><path d="${path}" fill="${color}"/></svg>`;
    } catch (_) {
        svg = '';
    }
    svgCache.set(key, svg);
    return svg;
};

// The codes of the document being rendered: the record's own reference
// (what the template passes to the letterhead) and, for a document saved
// in Documents, the document's own number and Document ID.
export const identityFor = (templateReference) => {
    const cur = CURRENT || {};
    const reference = String(templateReference || '').trim();
    const documentNo = cur.reference && cur.reference !== reference ? cur.reference : '';
    const publicId = cur.publicId || '';
    // The QR code opens the most precise code there is.
    const qrCode = publicId || documentNo || reference;
    return { reference, documentNo, publicId, qrCode };
};
