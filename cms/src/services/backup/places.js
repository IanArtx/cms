// ============================================================
// BACKUPS: WHERE THEY GO (v1.102.0)
// Google Drive, OneDrive, Dropbox, pCloud and email. Each place knows how
// to: ask for the permission (address), take it (exchange), say whose
// account it is (who), send a file (send), read it back (read) and remove
// one the company no longer keeps (remove).
//
// The app keys are settings of the server (Render › Environment), never
// typed into the system:
//   GOOGLE_CLIENT_ID / _SECRET      the same as for Google Calendar
//   MICROSOFT_CLIENT_ID / _SECRET   DROPBOX_CLIENT_ID / _SECRET
//   PCLOUD_CLIENT_ID / _SECRET
//
// WHAT EACH PERMISSION ALLOWS
//   Google Drive  only the files this system made (drive.file)
//   Dropbox       only its own folder under Apps (an "App folder" app)
//   OneDrive      the whole OneDrive: use an account of the company only
//   pCloud        what the app was given when it was made ("Specific folder")
// ============================================================
const fs = require('fs');
const crypto = require('crypto');
const { Readable } = require('stream');
const { createError } = require('../../utils/errors');

const PART = 8 * 1024 * 1024;     // sent in parts of 8 MB (a multiple of 256 KB and of 320 KB is needed, see each)
const PART_MS = 25 * 320 * 1024;  // OneDrive wants a multiple of 320 KB
const EMAIL_LIMIT = 18 * 1024 * 1024; // Gmail takes 25 MB, and a file grows by a third in an email

const redirectUri = (kind) => `${(process.env.BACKEND_URL || process.env.RENDER_EXTERNAL_URL || 'http://localhost:5000').replace(/\/$/, '')}/api/backups/connected/${kind.toLowerCase()}`;
const keys = (name) => ({ id: process.env[`${name}_CLIENT_ID`], secret: process.env[`${name}_CLIENT_SECRET`] });
const form = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null)).toString();

class PlaceError extends Error { constructor(message, broken = false) { super(message); this.broken = broken; } }
// broken = the permission is gone; trying again does not help
const explain = async (r, name) => {
    let t = ''; try { t = await r.text(); } catch (_) { /* no words */ }
    let m = t; try { const j = JSON.parse(t); m = j.error_description || j.error?.message || j.error_summary || (typeof j.error === 'string' ? j.error : '') || t; } catch (_) { /* plain text */ }
    const full = /quota|insufficient_space|storageQuotaExceeded|quotaLimitReached/i.test(t);
    const gone = r.status === 401 || /invalid_grant|expired_access_token|invalid_access_token/i.test(t);
    return new PlaceError(full ? `${name} is full.` : gone ? `${name} no longer accepts the connection. Connect it again.` : `${name} answered ${r.status}: ${String(m).slice(0, 160)}`, gone);
};
const ask = async (name, url, o = {}) => {
    let r; try { r = await fetch(url, { ...o, signal: AbortSignal.timeout(o.time || 120000) }); } catch (e) { throw new PlaceError(`${name} could not be reached (${e.name === 'TimeoutError' ? 'no answer in time' : e.cause?.code || e.message}).`); }
    if (!r.ok && !(o.also || []).includes(r.status)) throw await explain(r, name);
    return r;
};
const json = async (...a) => (await ask(...a)).json();
const bearer = (t) => ({ Authorization: `Bearer ${t}` });
const eachPart = async (file, size, part, fn) => {
    const h = await fs.promises.open(file, 'r');
    try { for (let at = 0; at < size; at += part) { const n = Math.min(part, size - at); const b = Buffer.alloc(n); await h.read(b, 0, n, at); await fn(b, at, at + n >= size); } } finally { await h.close(); }
};
// OAuth: a short pass made from the kept permission
const token = async (name, url, k, c, extra = {}) => {
    if (c.pass && c.until > Date.now() + 60000) return c.pass;
    const d = await json(name, url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form({ client_id: k.id, client_secret: k.secret, refresh_token: c.refresh, grant_type: 'refresh_token', ...extra }) });
    c.pass = d.access_token; c.until = Date.now() + (d.expires_in || 3600) * 1000;
    if (d.refresh_token && d.refresh_token !== c.refresh) { c.refresh = d.refresh_token; c.changed = true; } // Microsoft gives a new one each time
    return c.pass;
};
const exchangeAt = async (name, url, k, kind, code) => {
    const d = await json(name, url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form({ client_id: k.id, client_secret: k.secret, code, grant_type: 'authorization_code', redirect_uri: redirectUri(kind) }) });
    if (!d.refresh_token) throw new PlaceError(`${name} gave no lasting permission. Take this app off the account's list of connected apps and connect again.`);
    return { refresh: d.refresh_token, pass: d.access_token, until: Date.now() + (d.expires_in || 3600) * 1000 };
};

const GOOGLE = {
    label: 'Google Drive', env: 'GOOGLE', sees: 'The system sees only the files it made there.',
    address: (k, state) => `https://accounts.google.com/o/oauth2/v2/auth?${form({ client_id: k.id, redirect_uri: redirectUri('GOOGLE'), response_type: 'code', scope: 'https://www.googleapis.com/auth/drive.file', access_type: 'offline', prompt: 'consent', state })}`,
    exchange: (k, q) => exchangeAt('Google Drive', 'https://oauth2.googleapis.com/token', k, 'GOOGLE', q.code),
    pass: (k, c) => token('Google Drive', 'https://oauth2.googleapis.com/token', k, c),
    who: async (t) => (await json('Google Drive', 'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', { headers: bearer(t) })).user.emailAddress,
    folder: async (t, c, name, ref) => {
        if (ref) { const r = await ask('Google Drive', `https://www.googleapis.com/drive/v3/files/${ref}?fields=id,trashed`, { headers: bearer(t), also: [404] }); if (r.ok && !(await r.json()).trashed) return ref; }
        return (await json('Google Drive', 'https://www.googleapis.com/drive/v3/files?fields=id', { method: 'POST', headers: { ...bearer(t), 'Content-Type': 'application/json' }, body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder' }) })).id;
    },
    send: async (t, c, folder, file, name, size) => {
        const s = await ask('Google Drive', 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id', { method: 'POST', headers: { ...bearer(t), 'Content-Type': 'application/json', 'X-Upload-Content-Type': 'application/zip', 'X-Upload-Content-Length': String(size) }, body: JSON.stringify({ name, parents: [folder] }) });
        const to = s.headers.get('location'); let id = null;
        await eachPart(file, size, PART, async (b, at) => {
            const r = await ask('Google Drive', to, { method: 'PUT', headers: { 'Content-Range': `bytes ${at}-${at + b.length - 1}/${size}` }, body: b, also: [308], time: 600000 });
            if (r.ok) id = (await r.json()).id;
        });
        if (!id) throw new PlaceError('Google Drive did not confirm the file.');
        return id;
    },
    read: (t, c, id) => ask('Google Drive', `https://www.googleapis.com/drive/v3/files/${id}?alt=media`, { headers: bearer(t), time: 1800000 }),
    remove: (t, c, id) => ask('Google Drive', `https://www.googleapis.com/drive/v3/files/${id}`, { method: 'DELETE', headers: bearer(t), also: [404] }),
};
const MS = 'https://graph.microsoft.com/v1.0/me/drive';
const ONEDRIVE = {
    label: 'OneDrive', env: 'MICROSOFT', sees: 'Microsoft gives this permission for the whole OneDrive, not for one folder.', wholeAccount: true,
    address: (k, state) => `https://login.microsoftonline.com/common/oauth2/v2.0/authorize?${form({ client_id: k.id, redirect_uri: redirectUri('ONEDRIVE'), response_type: 'code', response_mode: 'query', scope: 'offline_access User.Read Files.ReadWrite', prompt: 'select_account', state })}`,
    exchange: (k, q) => exchangeAt('OneDrive', 'https://login.microsoftonline.com/common/oauth2/v2.0/token', k, 'ONEDRIVE', q.code),
    pass: (k, c) => token('OneDrive', 'https://login.microsoftonline.com/common/oauth2/v2.0/token', k, c, { scope: 'offline_access User.Read Files.ReadWrite' }),
    who: async (t) => { const d = await json('OneDrive', 'https://graph.microsoft.com/v1.0/me', { headers: bearer(t) }); return d.mail || d.userPrincipalName; },
    folder: async (t, c, name, ref) => {
        if (ref) { const r = await ask('OneDrive', `${MS}/items/${ref}?$select=id`, { headers: bearer(t), also: [404] }); if (r.ok) return ref; }
        const there = await ask('OneDrive', `${MS}/root:/${encodeURIComponent(name)}?$select=id`, { headers: bearer(t), also: [404] });
        if (there.ok) return (await there.json()).id;
        return (await json('OneDrive', `${MS}/root/children`, { method: 'POST', headers: { ...bearer(t), 'Content-Type': 'application/json' }, body: JSON.stringify({ name, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' }) })).id;
    },
    send: async (t, c, folder, file, name, size) => {
        const s = await json('OneDrive', `${MS}/items/${folder}:/${encodeURIComponent(name)}:/createUploadSession`, { method: 'POST', headers: { ...bearer(t), 'Content-Type': 'application/json' }, body: JSON.stringify({ item: { '@microsoft.graph.conflictBehavior': 'replace' } }) });
        let id = null;
        await eachPart(file, size, PART_MS, async (b, at) => {
            const r = await ask('OneDrive', s.uploadUrl, { method: 'PUT', headers: { 'Content-Range': `bytes ${at}-${at + b.length - 1}/${size}` }, body: b, time: 600000 });
            const d = await r.json(); if (d.id) id = d.id;
        });
        if (!id) throw new PlaceError('OneDrive did not confirm the file.');
        return id;
    },
    read: (t, c, id) => ask('OneDrive', `${MS}/items/${id}/content`, { headers: bearer(t), time: 1800000 }),
    remove: (t, c, id) => ask('OneDrive', `${MS}/items/${id}`, { method: 'DELETE', headers: bearer(t), also: [404] }),
};
const DBX = 'https://content.dropboxapi.com/2/files';
const arg = (o) => JSON.stringify(o).replace(/[\u007f-\uffff]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);
const DROPBOX = {
    label: 'Dropbox', env: 'DROPBOX', sees: 'The system has a folder of its own under Apps and sees nothing else.', ownFolder: true,
    address: (k, state) => `https://www.dropbox.com/oauth2/authorize?${form({ client_id: k.id, redirect_uri: redirectUri('DROPBOX'), response_type: 'code', token_access_type: 'offline', state })}`,
    exchange: (k, q) => exchangeAt('Dropbox', 'https://api.dropboxapi.com/oauth2/token', k, 'DROPBOX', q.code),
    pass: (k, c) => token('Dropbox', 'https://api.dropboxapi.com/oauth2/token', k, c),
    who: async (t) => (await json('Dropbox', 'https://api.dropboxapi.com/2/users/get_current_account', { method: 'POST', headers: bearer(t) })).email,
    folder: async (t, c, name) => `/${name}`, // made by itself with the first file
    send: async (t, c, folder, file, name, size) => {
        let session = null; let id = null; const path = `${folder}/${name}`;
        const post = (u, a, body) => ask('Dropbox', `${DBX}/${u}`, { method: 'POST', headers: { ...bearer(t), 'Content-Type': 'application/octet-stream', 'Dropbox-API-Arg': arg(a) }, body, time: 600000 });
        await eachPart(file, size, PART, async (b, at, last) => {
            if (at === 0) { session = (await (await post('upload_session/start', { close: false }, b)).json()).session_id; if (last) id = (await (await post('upload_session/finish', { cursor: { session_id: session, offset: size }, commit: { path, mode: 'overwrite', mute: true } }, Buffer.alloc(0))).json()).id; return; }
            if (last) id = (await (await post('upload_session/finish', { cursor: { session_id: session, offset: at }, commit: { path, mode: 'overwrite', mute: true } }, b)).json()).id;
            else await post('upload_session/append_v2', { cursor: { session_id: session, offset: at }, close: false }, b);
        });
        if (!id) throw new PlaceError('Dropbox did not confirm the file.');
        return id;
    },
    read: (t, c, id) => ask('Dropbox', `${DBX}/download`, { method: 'POST', headers: { ...bearer(t), 'Dropbox-API-Arg': arg({ path: id }) }, time: 1800000 }),
    remove: async (t, c, id) => {
        const r = await ask('Dropbox', 'https://api.dropboxapi.com/2/files/delete_v2', { method: 'POST', headers: { ...bearer(t), 'Content-Type': 'application/json' }, body: JSON.stringify({ path: id }), also: [409] });
        if (r.status === 409 && !/not_found/.test(await r.text())) throw new PlaceError('Dropbox did not remove the file.');
    },
};
const pc = async (c, method, o, extra = {}) => {
    const d = await json('pCloud', `https://${c.host}/${method}?${form(o)}`, { headers: bearer(c.pass), ...extra });
    if (d.result !== 0) { const gone = [1000, 2000, 2094, 2095].includes(d.result); throw new PlaceError(d.result === 2008 ? 'pCloud is full.' : gone ? 'pCloud no longer accepts the connection. Connect it again.' : `pCloud answered: ${d.error || d.result}`, gone); }
    return d;
};
const PCLOUD = {
    label: 'pCloud', env: 'PCLOUD', sees: 'The system uses the folder that pCloud allows it.',
    address: (k, state) => `https://my.pcloud.com/oauth2/authorize?${form({ client_id: k.id, response_type: 'code', redirect_uri: redirectUri('PCLOUD'), state })}`,
    exchange: async (k, q) => {
        const host = q.hostname === 'eapi.pcloud.com' || String(q.locationid) === '2' ? 'eapi.pcloud.com' : 'api.pcloud.com'; // Europe or the United States
        const d = await json('pCloud', `https://${host}/oauth2_token?${form({ client_id: k.id, client_secret: k.secret, code: q.code })}`);
        if (d.result !== 0 || !d.access_token) throw new PlaceError(`pCloud did not give the permission: ${d.error || d.result}`);
        return { pass: d.access_token, host };
    },
    pass: async (k, c) => c.pass, // does not run out
    who: async (t, c) => (await pc(c, 'userinfo', {})).email,
    folder: async (t, c, name) => String((await pc(c, 'createfolderifnotexists', { folderid: 0, name })).metadata.folderid),
    send: async (t, c, folder, file, name, size) => {
        const body = new FormData(); body.append('file', await fs.openAsBlob(file, { type: 'application/zip' }), name);
        const d = await pc(c, 'uploadfile', { folderid: folder, filename: name, nopartial: 1 }, { method: 'POST', body, time: 1800000 });
        const m = (d.metadata || [])[0]; if (!m || Number(m.size) !== size) throw new PlaceError('pCloud did not confirm the file.');
        return String(m.fileid);
    },
    read: async (t, c, id) => { const d = await pc(c, 'getfilelink', { fileid: id }); return ask('pCloud', `https://${d.hosts[0]}${d.path}`, { time: 1800000 }); },
    remove: async (t, c, id) => { const d = await json('pCloud', `https://${c.host}/deletefile?${form({ fileid: id })}`, { headers: bearer(c.pass) }); if (![0, 2009].includes(d.result)) throw new PlaceError(`pCloud answered: ${d.error || d.result}`); },
};
const EMAIL = { label: 'Email', sees: 'Above about 18 MB an email carries all records but not the uploaded files. Connect another place as well.' };
const KINDS = { GOOGLE, ONEDRIVE, DROPBOX, PCLOUD, EMAIL };
const ORDER = ['GOOGLE', 'DROPBOX', 'ONEDRIVE', 'PCLOUD', 'EMAIL'];

const of = (kind) => { const k = KINDS[String(kind || '').toUpperCase()]; if (!k) throw createError.notFound('Unknown place.'); return k; };
const prepared = (kind) => { const k = of(kind); if (!k.env) return { ready: true, missing: [] }; const x = keys(k.env); const missing = [!x.id && `${k.env}_CLIENT_ID`, !x.secret && `${k.env}_CLIENT_SECRET`].filter(Boolean); return { ready: !missing.length, missing, redirect: redirectUri(kind) }; };
const keysOf = (kind) => keys(of(kind).env);
// reads a file back and gives its check code; also writes it to `into`
const readBack = async (kind, c, id, into = null) => {
    const k = of(kind); const t = await k.pass(keysOf(kind), c); const r = await k.read(t, c, id);
    const h = crypto.createHash('sha256'); const out = into ? fs.createWriteStream(into) : null; let bytes = 0;
    try { for await (const b of Readable.fromWeb(r.body)) { h.update(b); bytes += b.length; if (out && !out.write(b)) await new Promise((ok) => out.once('drain', ok)); } } catch (e) { throw new PlaceError(`${k.label} broke off while the file was read back.`); } finally { if (out) await new Promise((ok) => out.end(ok)); }
    return { sha256: h.digest('hex'), bytes };
};
module.exports = { KINDS, ORDER, of, prepared, keysOf, redirectUri, readBack, PlaceError, EMAIL_LIMIT };
