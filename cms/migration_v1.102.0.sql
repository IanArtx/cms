-- ============================================================
-- MIGRATION v1.102.0 — BACKUPS MADE BY THE SYSTEM
--
--   1. backup_settings        how often, how many are kept, the company's code
--   2. backup_passwords       the password that locks the backups (stored locked)
--      backup_password_sheets the Excel list of every backup and its password,
--                             archived again each time a backup is made (locked)
--      backup_keepers         who keeps the password and when each proved it
--      backup_password_proofs every try to prove it
--   3. backup_places          Google Drive, OneDrive, Dropbox, pCloud, email;
--                             a Director approves each one
--   4. backups                one row for each backup, with its figures
--      backup_deliveries      where each copy went
--   5. system_copy            set only in a system that was made from a backup
--   6. the yearly test of a backup: the limit follows (365 days)
--
-- No figures of the company change. Safe to run again.
-- ============================================================
BEGIN;

-- 1. SETTINGS ----------------------------------------------------
CREATE TABLE IF NOT EXISTS backup_settings (
    id            SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    code          VARCHAR(8),                              -- "ZT" in ZT-Backup-0012; empty = from the company's name
    every         VARCHAR(8) NOT NULL DEFAULT 'MONTH' CHECK (every IN ('DAY', 'WEEK', 'MONTH', 'QUARTER')),
    on_day        SMALLINT NOT NULL DEFAULT 1 CHECK (on_day BETWEEN 0 AND 28), -- WEEK: 0 = Sunday … 6; MONTH / QUARTER: 1–28, 0 = the last day
    at_time       TIME NOT NULL DEFAULT '02:00',           -- Kampala time
    keep_last     SMALLINT DEFAULT 12 CHECK (keep_last IS NULL OR keep_last BETWEEN 2 AND 366), -- empty = all of them
    prove_months  SMALLINT NOT NULL DEFAULT 2 CHECK (prove_months BETWEEN 1 AND 12),
    last_no       INTEGER NOT NULL DEFAULT 0,              -- never goes back, so a number is never used twice
    next_at       TIMESTAMPTZ,
    no_place_told_at TIMESTAMPTZ,
    updated_by    INTEGER REFERENCES users(id),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO backup_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- 2. THE PASSWORD ------------------------------------------------
CREATE TABLE IF NOT EXISTS backup_passwords (
    no           INTEGER PRIMARY KEY,
    secret       TEXT NOT NULL,                            -- locked with a key made from the server's own secret
    made_by      INTEGER REFERENCES users(id),
    made_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    replaced_at  TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS backup_keepers (
    user_id        INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    where_kept     VARCHAR(200),
    added_by       INTEGER REFERENCES users(id),
    added_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    proved_no      INTEGER,                                -- the password the person proved last
    proved_at      TIMESTAMPTZ,
    reminded_at    TIMESTAMPTZ,
    sheet_no       INTEGER,                                -- the newest password on the sheet the person downloaded
    sheet_at       TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS backup_password_proofs (
    id           SERIAL PRIMARY KEY,
    user_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
    password_no  INTEGER,
    ok           BOOLEAN NOT NULL,
    tried_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_backup_password_proofs ON backup_password_proofs (user_id, tried_at DESC);

-- 3. WHERE THEY GO -----------------------------------------------
CREATE TABLE IF NOT EXISTS backup_places (
    id            SERIAL PRIMARY KEY,
    kind          VARCHAR(10) NOT NULL CHECK (kind IN ('GOOGLE', 'ONEDRIVE', 'DROPBOX', 'PCLOUD', 'EMAIL')),
    account       TEXT,                                    -- the address of the account, or the email addresses
    folder        VARCHAR(120),
    folder_ref    TEXT,
    connection    TEXT,                                    -- the permission given by the owner of the account (locked)
    status        VARCHAR(10) NOT NULL DEFAULT 'NEW'
                  CHECK (status IN ('NEW', 'WAITING', 'APPROVED', 'DECLINED', 'BROKEN', 'REMOVED')),
    tested_at     TIMESTAMPTZ,
    asked_by      INTEGER REFERENCES users(id),
    asked_at      TIMESTAMPTZ,
    decided_by    INTEGER REFERENCES users(id),
    decided_at    TIMESTAMPTZ,
    reason        TEXT,                                    -- why declined, or why taken off
    removed_by    INTEGER REFERENCES users(id),
    removed_at    TIMESTAMPTZ,
    last_error    TEXT,
    created_by    INTEGER REFERENCES users(id),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_backup_places_kind ON backup_places (kind) WHERE status IN ('NEW', 'WAITING', 'APPROVED', 'BROKEN');

-- 4. THE BACKUPS -------------------------------------------------
CREATE TABLE IF NOT EXISTS backups (
    id             SERIAL PRIMARY KEY,
    no             INTEGER NOT NULL UNIQUE,
    file_name      VARCHAR(200),
    from_date      DATE,
    to_date        DATE,
    made_by        INTEGER REFERENCES users(id),           -- empty = by itself
    why            VARCHAR(300),
    status         VARCHAR(8) NOT NULL DEFAULT 'RUNNING' CHECK (status IN ('RUNNING', 'COMPLETE', 'PARTLY', 'FAILED')),
    step           SMALLINT NOT NULL DEFAULT 1,            -- 1 records, 2 documents, 3 lock, 4 send, 5 read back
    size_bytes     BIGINT,
    records_bytes  BIGINT,                                 -- the smaller file for email
    sha256         CHAR(64),
    records_sha256 CHAR(64),
    password_no    INTEGER,
    system_version VARCHAR(20),
    totals         JSONB,                                  -- the figures of that day
    parts          JSONB,                                  -- the folders inside, with their sizes
    warnings       JSONB,
    error          TEXT,
    started_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at    TIMESTAMPTZ,
    told_at        TIMESTAMPTZ                             -- when a problem was told to the Admin and the Directors
);
CREATE TABLE IF NOT EXISTS backup_deliveries (
    id          SERIAL PRIMARY KEY,
    backup_id   INTEGER NOT NULL REFERENCES backups(id) ON DELETE CASCADE,
    place_id    INTEGER NOT NULL REFERENCES backup_places(id),
    whole       BOOLEAN NOT NULL DEFAULT TRUE,             -- FALSE = the records without the documents
    status      VARCHAR(8) NOT NULL DEFAULT 'WAITING' CHECK (status IN ('WAITING', 'ARRIVED', 'FAILED', 'REMOVED')),
    tries       SMALLINT NOT NULL DEFAULT 0,
    tried_at    TIMESTAMPTZ[] NOT NULL DEFAULT '{}',
    next_try_at TIMESTAMPTZ,
    arrived_at  TIMESTAMPTZ,
    checked_at  TIMESTAMPTZ,                               -- the copy was read back and is whole
    remote_ref  TEXT,
    error       TEXT,
    removed_at  TIMESTAMPTZ,
    UNIQUE (backup_id, place_id)
);
CREATE INDEX IF NOT EXISTS idx_backup_deliveries_waiting ON backup_deliveries (next_try_at) WHERE status = 'WAITING';

CREATE TABLE IF NOT EXISTS backup_password_sheets (
    id          SERIAL PRIMARY KEY,
    backup_id   INTEGER REFERENCES backups(id) ON DELETE SET NULL,
    password_no INTEGER NOT NULL,
    file        BYTEA NOT NULL,                            -- the Excel file, locked like the password
    made_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. A SYSTEM MADE FROM A BACKUP ---------------------------------
CREATE TABLE IF NOT EXISTS system_copy (
    id           SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    purpose      VARCHAR(4) NOT NULL CHECK (purpose IN ('TEST', 'REAL')),
    backup_no    INTEGER,
    file_name    TEXT,
    backup_made  TIMESTAMPTZ,
    result       JSONB,
    restored_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    opened_at    TIMESTAMPTZ                               -- REAL: when everyone was asked to set a new password
);
COMMENT ON TABLE system_copy IS
    'v1.102.0 — empty in a normal system. TEST: no email and no nightly work, for good. REAL: the same until opened_at.';

-- 6. A TEST ONCE A YEAR ------------------------------------------
UPDATE statistics_rules SET limit_value = 365 WHERE rule_key = 'BACKUP_UNTESTED' AND limit_value = 90 AND updated_by IS NULL;

COMMIT;
