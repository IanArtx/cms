// ============================================================
// THE DAYS OF A REGULAR MEETING (v1.101.0)
//
// "Monthly meetings shouldn't be tied to only monthly - quarterly and any
// other specified period." A period is { unit, every, pattern }:
//   unit     DAY | WEEK | MONTH        every  1, 2, 3 …
//            (quarter = MONTH × 3, half-year = MONTH × 6, year = MONTH × 12)
//   pattern  SAME          the same day of the month (the 31st falls on the
//                          last day of a shorter month), or simply every
//                          N days / weeks
//            NTH_WEEKDAY   like the first day: "the second Saturday". A
//                          fifth one becomes "the last" one
//            LAST_WORKDAY  the last Monday–Friday of the month (public
//                          holidays are not looked at)
// Meeting number k is counted from the anchor (the first day), never from
// the one before, so a meeting moved by itself does not shift the others.
// Pure functions: no database, nothing stored.
// ============================================================

const DAY = 86400000;
const parse = (s) => new Date(`${String(s).slice(0, 10)}T00:00:00Z`);
const fmt = (d) => d.toISOString().slice(0, 10);
const lastDay = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const NTH = { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', '-1': 'last' };

// which weekday of its month a day is: { nth: 1–4 or -1 (last), weekday }
const nthOf = (s) => {
    const d = parse(s);
    const n = Math.floor((d.getUTCDate() - 1) / 7) + 1;
    return { nth: n > 4 ? -1 : n, weekday: d.getUTCDay() };
};
const weekdayOfMonth = (y, m, nth, weekday) => {
    if (nth === -1) {
        const last = new Date(Date.UTC(y, m, lastDay(y, m)));
        return new Date(last.getTime() - ((last.getUTCDay() - weekday + 7) % 7) * DAY);
    }
    const first = new Date(Date.UTC(y, m, 1));
    return new Date(Date.UTC(y, m, 1 + ((weekday - first.getUTCDay() + 7) % 7) + (nth - 1) * 7));
};
const lastWorkday = (y, m) => {
    let d = new Date(Date.UTC(y, m, lastDay(y, m)));
    while ([0, 6].includes(d.getUTCDay())) d = new Date(d.getTime() - DAY);
    return d;
};
const isLastWorkday = (s) => { const d = parse(s); return fmt(lastWorkday(d.getUTCFullYear(), d.getUTCMonth())) === fmt(d); };

const dateAt = (rule, anchor, k) => {
    const a = parse(anchor);
    const n = k * rule.every;
    if (rule.unit === 'DAY') return fmt(new Date(a.getTime() + n * DAY));
    if (rule.unit === 'WEEK') return fmt(new Date(a.getTime() + n * 7 * DAY));
    const t = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + n, 1));
    const y = t.getUTCFullYear();
    const m = t.getUTCMonth();
    if (rule.pattern === 'NTH_WEEKDAY') { const w = nthOf(anchor); return fmt(weekdayOfMonth(y, m, w.nth, w.weekday)); }
    if (rule.pattern === 'LAST_WORKDAY') return fmt(lastWorkday(y, m));
    return fmt(new Date(Date.UTC(y, m, Math.min(a.getUTCDate(), lastDay(y, m)))));
};

// the rule in words, for people
const PERIOD = { 'MONTH1': 'every month', 'MONTH3': 'every quarter', 'MONTH6': 'every half year', 'MONTH12': 'every year', 'WEEK1': 'every week', 'DAY1': 'every day' };
const periodWords = (rule) => PERIOD[`${rule.unit}${rule.every}`] || `every ${rule.every} ${rule.unit.toLowerCase()}s`;
const inWords = (rule, anchor) => {
    if (!rule) return 'once';
    const p = periodWords(rule);
    if (!anchor) return p;
    if (rule.unit === 'WEEK') return `${p}, on ${WEEKDAYS[parse(anchor).getUTCDay()]}`;
    if (rule.unit === 'DAY') return p;
    if (rule.pattern === 'NTH_WEEKDAY') { const w = nthOf(anchor); return `${p}, on the ${NTH[w.nth]} ${WEEKDAYS[w.weekday]}`; }
    if (rule.pattern === 'LAST_WORKDAY') return `${p}, on the last working day`;
    return `${p}, on day ${parse(anchor).getUTCDate()}`;
};

// Checks what somebody typed; returns a clean rule or throws a message.
const cleanRule = (r) => {
    if (!r) return null;
    const unit = String(r.unit || '').toUpperCase();
    const every = Number(r.every);
    const pattern = unit === 'MONTH' ? String(r.pattern || 'SAME').toUpperCase() : 'SAME';
    if (!['DAY', 'WEEK', 'MONTH'].includes(unit)) throw new Error('Choose how often: days, weeks or months.');
    const max = { DAY: 365, WEEK: 104, MONTH: 60 }[unit];
    if (!Number.isInteger(every) || every < 1 || every > max) throw new Error(`"Every" must be a whole number from 1 to ${max} for ${unit.toLowerCase()}s.`);
    if (!['SAME', 'NTH_WEEKDAY', 'LAST_WORKDAY'].includes(pattern)) throw new Error('Choose which day of the month.');
    return { unit, every, pattern };
};

module.exports = { dateAt, inWords, periodWords, cleanRule, nthOf, isLastWorkday, lastWorkday };
