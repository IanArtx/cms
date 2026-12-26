-- ============================================================
-- MIGRATION v1.99.0 — STATISTICS, THE YEARLY BUDGET, FIGURES TO LOOK AT
--
-- Requested 23 Dec 2026 (statistics) and 26 Dec 2026 (budget, 40%):
-- "there should be provision to make and add an estimated budget which
-- is compared to what is actually the budget as the year goes" and "A
-- 40% holding should raise a warning but if true it can be lowered".
--
--   1. budgets, budget_versions, budget_lines: one budget per financial
--      year, in UGX, one amount per category and month. The Treasurer
--      prepares a version, one Director approves it. The first approved
--      version is kept for comparison.
--   2. statistics_rules: the limits that raise a flag (editable).
--   3. statistics_flags: what was raised, checked, confirmed, closed.
--   4. statistics_checks: the nightly checks that the figures agree.
--   5. statistics_benchmarks: treasury bill and price growth to compare
--      with, each with its date and source.
--   6. statistics_months: the share value at each month end as it was
--      worked out, with the version of the formula.
--
-- Statistics are worked out from the existing records. Nothing in the
-- books changes. Safe to run more than once.
-- ============================================================

BEGIN;

-- 1. THE YEARLY BUDGET ----------------------------------------
CREATE TABLE IF NOT EXISTS budgets (
    id            SERIAL PRIMARY KEY,
    reference_id  INTEGER NOT NULL REFERENCES references_registry(id),
    end_year      INTEGER NOT NULL UNIQUE,
    label         VARCHAR(20) NOT NULL,
    start_date    DATE NOT NULL,
    end_date      DATE NOT NULL,
    currency_id   INTEGER NOT NULL REFERENCES currencies(id),
    created_by    INTEGER REFERENCES users(id),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS budget_versions (
    id            SERIAL PRIMARY KEY,
    budget_id     INTEGER NOT NULL REFERENCES budgets(id) ON DELETE CASCADE,
    version_no    INTEGER NOT NULL,
    status        VARCHAR(12) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'WAITING', 'APPROVED', 'REFUSED', 'REPLACED')),
    reason        TEXT,
    prepared_by   INTEGER NOT NULL REFERENCES users(id),
    prepared_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    submitted_at  TIMESTAMPTZ,
    decided_by    INTEGER REFERENCES users(id),
    decided_at    TIMESTAMPTZ,
    decision_note TEXT,
    UNIQUE (budget_id, version_no),
    CONSTRAINT budget_not_own_approval CHECK (status <> 'APPROVED' OR decided_by <> prepared_by)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_budget_open ON budget_versions (budget_id) WHERE status IN ('DRAFT', 'WAITING', 'REFUSED');
CREATE UNIQUE INDEX IF NOT EXISTS uq_budget_in_force ON budget_versions (budget_id) WHERE status = 'APPROVED';
CREATE TABLE IF NOT EXISTS budget_lines (
    id            SERIAL PRIMARY KEY,
    version_id    INTEGER NOT NULL REFERENCES budget_versions(id) ON DELETE CASCADE,
    nature        VARCHAR(8) NOT NULL CHECK (nature IN ('INCOME', 'EXPENSE')),
    category_id   INTEGER REFERENCES categories(id),
    gl_code       VARCHAR(20),
    amounts       NUMERIC(20,2)[] NOT NULL,
    note          TEXT,
    CONSTRAINT budget_line_one_kind CHECK ((category_id IS NULL) <> (gl_code IS NULL)),
    CONSTRAINT budget_line_twelve_months CHECK (array_length(amounts, 1) = 12)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_budget_line ON budget_lines (version_id, nature, COALESCE(category_id, 0), COALESCE(gl_code, ''));
COMMENT ON TABLE budget_versions IS
    'v1.99.0 — the Treasurer prepares, one Director (never the preparer) approves. A later change is a new version; the earlier one becomes REPLACED and stays. The first approved version is the original budget.';

-- 2. THE LIMITS -----------------------------------------------
CREATE TABLE IF NOT EXISTS statistics_rules (
    rule_key      VARCHAR(40) PRIMARY KEY,
    level         VARCHAR(8) NOT NULL CHECK (level IN ('CRITICAL', 'WARNING', 'INFO')),
    limit_value   NUMERIC(14,4),
    min_amount    NUMERIC(20,2),
    is_on         BOOLEAN NOT NULL DEFAULT TRUE,
    updated_by    INTEGER REFERENCES users(id),
    updated_at    TIMESTAMPTZ,
    update_reason TEXT
);
INSERT INTO statistics_rules (rule_key, level, limit_value, min_amount) VALUES
    ('HOLDING_SHARE',    'WARNING',  40,  NULL),
    ('TRANSFER_RATE',    'WARNING',  2,   NULL),
    ('COST_OVER_BUDGET', 'WARNING',  1.5, 100000),
    ('LATE_IN_A_ROW',    'WARNING',  3,   NULL),
    ('REQUEST_WAITING',  'WARNING',  7,   NULL),
    ('HIGH_COST_MONTH',  'INFO',     1.5, 100000),
    ('OWN_APPROVAL',     'CRITICAL', NULL, NULL),
    ('BOOKS_DISAGREE',   'CRITICAL', NULL, NULL),
    ('OLD_COMPARISON',   'INFO',     120, NULL)
ON CONFLICT (rule_key) DO NOTHING;

-- 3. WHAT WAS RAISED ------------------------------------------
CREATE TABLE IF NOT EXISTS statistics_flags (
    id               SERIAL PRIMARY KEY,
    rule_key         VARCHAR(40) NOT NULL REFERENCES statistics_rules(rule_key),
    subject_key      VARCHAR(80) NOT NULL,
    level            VARCHAR(8) NOT NULL CHECK (level IN ('CRITICAL', 'WARNING', 'INFO')),
    audience         VARCHAR(8) NOT NULL DEFAULT 'EVERYONE' CHECK (audience IN ('EVERYONE', 'OFFICERS')),
    title            TEXT NOT NULL,
    body             TEXT NOT NULL,
    link             TEXT,
    figure           NUMERIC(20,4),
    about_users      INTEGER[] NOT NULL DEFAULT '{}',
    first_seen       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    closed_at        TIMESTAMPTZ,
    checked_by       INTEGER REFERENCES users(id),
    checked_at       TIMESTAMPTZ,
    check_note       TEXT,
    confirmed_by     INTEGER REFERENCES users(id),
    confirmed_at     TIMESTAMPTZ,
    confirmed_reason TEXT,
    confirmed_figure NUMERIC(20,4),
    told_at          TIMESTAMPTZ,
    summary_at       TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_statistics_flag_open ON statistics_flags (rule_key, subject_key) WHERE closed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_statistics_flags_seen ON statistics_flags (closed_at, last_seen DESC);
COMMENT ON TABLE statistics_flags IS
    'v1.99.0 — one problem, one flag. It updates itself every night and closes when the problem is gone. confirmed_* : a holding above the limit that a Director or the Treasurer found right (it is then information only).';

-- 4. DO THE FIGURES AGREE? ------------------------------------
CREATE TABLE IF NOT EXISTS statistics_checks (
    check_key   VARCHAR(40) NOT NULL,
    run_on      DATE NOT NULL,
    label       TEXT NOT NULL,
    ok          BOOLEAN NOT NULL,
    kept        NUMERIC(24,4),
    worked_out  NUMERIC(24,4),
    detail      TEXT,
    ran_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (check_key, run_on)
);

-- 5. WHAT TO COMPARE WITH -------------------------------------
CREATE TABLE IF NOT EXISTS statistics_benchmarks (
    id          SERIAL PRIMARY KEY,
    kind        VARCHAR(12) NOT NULL CHECK (kind IN ('TBILL', 'PRICES')),
    annual_pct  NUMERIC(8,4) NOT NULL CHECK (annual_pct > -100 AND annual_pct < 1000),
    tax_pct     NUMERIC(6,3) NOT NULL DEFAULT 0 CHECK (tax_pct >= 0 AND tax_pct < 100),
    as_at       DATE NOT NULL,
    source      TEXT NOT NULL,
    set_by      INTEGER REFERENCES users(id),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (kind, as_at)
);
INSERT INTO statistics_benchmarks (kind, annual_pct, tax_pct, as_at, source) VALUES
    ('TBILL',  14.70, 20, '2026-12-16', 'Bank of Uganda, treasury bill auction of 16 December 2026'),
    ('PRICES', 7.20,  0,  '2026-11-30', 'Uganda Bureau of Statistics, yearly price growth, November 2026')
ON CONFLICT (kind, as_at) DO NOTHING;

-- 6. MONTH ENDS AS WORKED OUT ---------------------------------
CREATE TABLE IF NOT EXISTS statistics_months (
    figure_key   VARCHAR(40) NOT NULL,
    month_end    DATE NOT NULL,
    formula      SMALLINT NOT NULL DEFAULT 1,
    value_ugx    NUMERIC(24,4),
    value_eur    NUMERIC(24,4),
    parts        JSONB,
    worked_out_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (figure_key, month_end, formula)
);

COMMIT;
