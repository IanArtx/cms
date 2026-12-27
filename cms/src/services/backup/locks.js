// ============================================================
// BACKUPS: LOCKING WHAT MUST NOT BE READ (v1.102.0)
// The backup password, the Excel list of passwords and the permissions
// for Google Drive & co. are stored locked (AES-256-GCM). The key is made
// from the server's own secret (JWT_SECRET), which is never in the
// database. If that secret is changed, they cannot be opened any more:
// the page then asks for the password and the connections again.
// ============================================================
const crypto = require('crypto');

const key = () => Buffer.from(crypto.hkdfSync('sha256', String(process.env.JWT_SECRET || ''), 'cms-backups', 'v1.102.0', 32));
const lockBytes = (buf) => {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
    const body = Buffer.concat([c.update(buf), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), body]);
};
const openBytes = (buf) => {
    const d = crypto.createDecipheriv('aes-256-gcm', key(), buf.subarray(0, 12));
    d.setAuthTag(buf.subarray(12, 28));
    return Buffer.concat([d.update(buf.subarray(28)), d.final()]);
};
const lock = (text) => lockBytes(Buffer.from(String(text), 'utf8')).toString('base64');
// null when it cannot be opened (the server's secret was changed)
const open = (locked) => { try { return openBytes(Buffer.from(String(locked), 'base64')).toString('utf8'); } catch (_) { return null; } };
const same = (a, b) => {
    const x = crypto.createHash('sha256').update(String(a)).digest(); const y = crypto.createHash('sha256').update(String(b)).digest();
    return crypto.timingSafeEqual(x, y);
};
module.exports = { lock, open, lockBytes, openBytes, same };
