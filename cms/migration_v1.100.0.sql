-- ============================================================
-- MIGRATION v1.100.0 — THE REST OF THE STATISTICS
--
-- Requested 23 Dec 2026, screens approved 26 Dec 2026: Money and FX,
-- Investments, Office and governance, Legal deadlines, System use,
-- System health.
--
--   1. legal_deadlines: what the company must file or renew and the
--      system cannot work out by itself (annual return, data protection,
--      licences), with the day it was done.
--   2. usage_*: which parts of the system are used. TOTALS ONLY. A person
--      is a code that only means something with that month's key; the key
--      is deleted when the month is over, and then only the total stays.
--      No time, no page, no names.
--   3. system_*: is the system up, how fast does it answer, errors,
--      emails, size, and the backups the Admin has looked at.
--   4. One more limit: a backup nobody has tested for too long.
--
-- Nothing in the books changes. Safe to run more than once.
-- ============================================================

BEGIN;

-- 1. LEGAL DEADLINES THE COMPANY ENTERS -----------------------
CREATE TABLE IF NOT EXISTS legal_deadlines (
    id              SERIAL PRIMARY KEY,
    reference_id    INTEGER NOT NULL REFERENCES references_registry(id),
    title           VARCHAR(160) NOT NULL,
    authority       VARCHAR(80) NOT NULL,
    due_date        DATE NOT NULL,
    repeats_months  SMALLINT CHECK (repeats_months BETWEEN 1 AND 120),
    note            TEXT,
    status          VARCHAR(10) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'DONE', 'REMOVED')),
    done_on         DATE,
    done_reference  VARCHAR(120),
    done_by         INTEGER REFERENCES users(id),
    done_at         TIMESTAMPTZ,
    previous_id     INTEGER REFERENCES legal_deadlines(id),
    removed_by      INTEGER REFERENCES users(id),
    removed_reason  TEXT,
    reminded_days   SMALLINT,
    created_by      INTEGER REFERENCES users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT legal_deadline_done CHECK (status <> 'DONE' OR done_on IS NOT NULL),
    CONSTRAINT legal_deadline_removed CHECK (status <> 'REMOVED' OR removed_reason IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS legal_deadlines_open ON legal_deadlines (due_date) WHERE status = 'OPEN';
CREATE UNIQUE INDEX IF NOT EXISTS legal_deadlines_next ON legal_deadlines (previous_id) WHERE previous_id IS NOT NULL;

-- 2. SYSTEM USE, TOTALS ONLY ----------------------------------
CREATE TABLE IF NOT EXISTS usage_keys (
    month  CHAR(7) PRIMARY KEY,
    salt   TEXT NOT NULL            -- deleted when the month is over
);
CREATE TABLE IF NOT EXISTS usage_seen (
    month  CHAR(7) NOT NULL,
    part   VARCHAR(20) NOT NULL,
    person TEXT NOT NULL,           -- a code, not a name; deleted with the key
    PRIMARY KEY (month, part, person)
);
CREATE TABLE IF NOT EXISTS usage_months (
    month   CHAR(7) NOT NULL,
    part    VARCHAR(20) NOT NULL,
    people  INTEGER NOT NULL,
    PRIMARY KEY (month, part)
);
CREATE TABLE IF NOT EXISTS usage_tasks (
    month     CHAR(7) NOT NULL,
    task      VARCHAR(20) NOT NULL,
    started   INTEGER NOT NULL DEFAULT 0,
    finished  INTEGER NOT NULL DEFAULT 0,
    times     INTEGER[] NOT NULL DEFAULT '{}',  -- how many finished within each length of time
    PRIMARY KEY (month, task)
);

-- 3. SYSTEM HEALTH --------------------------------------------
CREATE TABLE IF NOT EXISTS system_days (
    day             DATE PRIMARY KEY,
    requests        INTEGER NOT NULL DEFAULT 0,
    errors          INTEGER NOT NULL DEFAULT 0,
    speeds          INTEGER[] NOT NULL DEFAULT '{}', -- how many answers within each length of time
    emails_sent     INTEGER NOT NULL DEFAULT 0,
    emails_failed   INTEGER NOT NULL DEFAULT 0,
    signins_blocked INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS system_heartbeat (
    id          SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    first_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS system_downtime (
    id       SERIAL PRIMARY KEY,
    from_at  TIMESTAMPTZ NOT NULL,
    to_at    TIMESTAMPTZ NOT NULL,
    CHECK (to_at > from_at)
);
CREATE TABLE IF NOT EXISTS system_sizes (
    day             DATE PRIMARY KEY,
    database_bytes  BIGINT NOT NULL,
    document_bytes  BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS system_backup_notes (
    id           SERIAL PRIMARY KEY,
    kind         VARCHAR(12) NOT NULL CHECK (kind IN ('SEEN', 'RESTORED')),
    happened_on  DATE NOT NULL,
    note         TEXT NOT NULL,
    recorded_by  INTEGER REFERENCES users(id),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. ONE MORE LIMIT -------------------------------------------
INSERT INTO statistics_rules (rule_key, level, limit_value, min_amount) VALUES
    ('BACKUP_UNTESTED', 'INFO', 90, NULL)
ON CONFLICT (rule_key) DO NOTHING;

COMMIT;
