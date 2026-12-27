// ============================================================
// BACKUPS: WHEN THE NEXT ONE IS (v1.102.0) — dates only, no database.
// Kampala time (UTC+3, no summer time).
//   DAY      every day
//   WEEK     on_day 0 = Sunday … 6 = Saturday
//   MONTH    on_day 1–28, 0 = the last day of the month
//   QUARTER  the same day in January, April, July and October
// ============================================================
const H3 = 3 * 3600000;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const kampala = (d = new Date()) => new Date(new Date(d).getTime() + H3).toISOString().slice(0, 10);
const at = (y, m, d, time) => { const [h, min] = String(time || '02:00').split(':').map(Number); return new Date(Date.UTC(y, m, d, h, min) - H3); };
const lastDay = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();

const nextAfter = (rule, after = new Date()) => {
    const [y, m, d] = kampala(after).split('-').map(Number);
    if (rule.every === 'DAY' || rule.every === 'WEEK') {
        for (let i = 0; i <= 8; i++) {
            const x = at(y, m - 1, d + i, rule.at_time);
            const day = new Date(x.getTime() + H3).getUTCDay();
            if (x > after && (rule.every === 'DAY' || day === rule.on_day)) return x;
        }
    }
    for (let i = 0; i <= 15; i++) {
        const mm = m - 1 + i; const yy = y + Math.floor(mm / 12); const mo = mm % 12;
        if (rule.every === 'QUARTER' && mo % 3 !== 0) continue;
        const x = at(yy, mo, rule.on_day === 0 ? lastDay(yy, mo) : rule.on_day, rule.at_time);
        if (x > after) return x;
    }
    return null;
};
const nextOnes = (rule, n = 4, after = new Date()) => { const out = []; let x = after; for (let i = 0; i < n; i++) { x = nextAfter(rule, x); if (!x) break; out.push(x.toISOString()); } return out; };
const addMonths = (d, n) => { const x = new Date(d); const day = x.getUTCDate(); x.setUTCDate(1); x.setUTCMonth(x.getUTCMonth() + n); x.setUTCDate(Math.min(day, lastDay(x.getUTCFullYear(), x.getUTCMonth()))); return x; };
module.exports = { nextAfter, nextOnes, kampala, addMonths, DAYS };
