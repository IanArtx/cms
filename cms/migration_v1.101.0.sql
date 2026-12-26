-- ============================================================
-- MIGRATION v1.101.0 — MEETINGS, EVENTS AND DOCUMENTS TOGETHER
--
-- Requested 26 Dec 2026, screens approved the same day: more kinds of
-- meeting than the AGM, EGM and board meeting; regular meetings with any
-- period; the agenda and the minutes kept once, on the meeting, whether
-- they are written there or in the document generator; the last minutes
-- found by themselves; action points that are followed up.
--
--   1. meeting_types: the company's own types (members' meeting,
--      management meeting, finance review, project meeting, and any the
--      company adds). The AGM, EGM and board meeting are NOT in here:
--      they keep the form for URSB, exactly as before.
--   2. meeting_series: a regular meeting and its period.
--   3. company_meetings: a fourth value, INTERNAL, for the company's own
--      types, and the type / series / project / investment it belongs to.
--   4. meeting_attendance: the answer "coming / not coming" given before
--      the meeting. What the minutes record (status) stays the final word.
--   5. meeting_decisions and meeting_actions.
--   6. meeting_document_choices: earlier agendas and minutes somebody
--      looked at and left as they are.
--
-- No existing meeting, resolution, register or document is changed.
-- Safe to run more than once.
-- ============================================================

BEGIN;

-- 1. THE COMPANY'S OWN TYPES OF MEETING ------------------------
CREATE TABLE IF NOT EXISTS meeting_types (
    id              SERIAL PRIMARY KEY,
    code            VARCHAR(6)   NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{2,6}$'),   -- used in the reference: MTG-FIN-202701-00001
    name            VARCHAR(80)  NOT NULL,
    invite          VARCHAR(20)  NOT NULL CHECK (invite IN ('MEMBERS', 'OFFICERS', 'DIRECTORS', 'TREASURY_DIRECTORS', 'PROJECT', 'CHOSEN')),
    invite_user_ids INTEGER[]    NOT NULL DEFAULT '{}',
    agenda          JSONB        NOT NULL DEFAULT '[]'::jsonb,   -- [{ title, description }]
    notice_days     SMALLINT     NOT NULL DEFAULT 7 CHECK (notice_days BETWEEN 0 AND 90),
    must_attend     VARCHAR(8)   NOT NULL DEFAULT 'NONE' CHECK (must_attend IN ('NONE', 'NUMBER', 'HALF')),
    must_attend_no  SMALLINT     CHECK (must_attend_no BETWEEN 1 AND 500),
    read_by         VARCHAR(8)   NOT NULL DEFAULT 'INVITED' CHECK (read_by IN ('INVITED', 'MEMBERS')),
    usual_rule      JSONB,                                       -- { unit, every, pattern } or null: no fixed time
    caller_roles    TEXT[]       NOT NULL DEFAULT '{}',          -- who else may call one (besides Admin, Secretary, Assistant Secretary, Directors)
    belongs_to      VARCHAR(8)   NOT NULL DEFAULT 'NONE' CHECK (belongs_to IN ('NONE', 'PROJECT')),
    is_active       BOOLEAN      NOT NULL DEFAULT TRUE,
    sort_order      SMALLINT     NOT NULL DEFAULT 100,
    created_by      INTEGER REFERENCES users(id),
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_by      INTEGER REFERENCES users(id),
    updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CHECK (must_attend <> 'NUMBER' OR must_attend_no IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_meeting_types_name ON meeting_types (LOWER(name));

INSERT INTO meeting_types (code, name, invite, agenda, notice_days, must_attend, read_by, usual_rule, caller_roles, belongs_to, sort_order) VALUES
('MEM', 'Members'' meeting', 'MEMBERS',
 '[{"title":"Opening and attendance"},{"title":"Minutes of the last meeting"},{"title":"Action points of the last meeting"},{"title":"Contributions and capital goals"},{"title":"Projects and investments"},{"title":"Any other business"}]',
 7, 'NONE', 'MEMBERS', '{"unit":"MONTH","every":1,"pattern":"NTH_WEEKDAY"}', '{}', 'NONE', 10),
('MGT', 'Management meeting', 'OFFICERS',
 '[{"title":"Opening and attendance"},{"title":"Minutes of the last meeting"},{"title":"Action points of the last meeting"},{"title":"Work of each officer"},{"title":"Any other business"}]',
 3, 'NONE', 'INVITED', '{"unit":"WEEK","every":6,"pattern":"SAME"}', '{}', 'NONE', 20),
('FIN', 'Finance review', 'TREASURY_DIRECTORS',
 '[{"title":"Opening and attendance"},{"title":"Minutes of the last meeting"},{"title":"Action points of the last meeting"},{"title":"Cash and accounts"},{"title":"Budget compared with what was spent"},{"title":"Money coming in and going out next"},{"title":"Any other business"}]',
 7, 'NONE', 'INVITED', '{"unit":"MONTH","every":3,"pattern":"NTH_WEEKDAY"}', '{Treasurer}', 'NONE', 30),
('PRJ', 'Project meeting', 'PROJECT',
 '[{"title":"Opening and attendance"},{"title":"Minutes of the last meeting"},{"title":"Progress"},{"title":"Costs so far"},{"title":"What comes next"}]',
 3, 'NONE', 'INVITED', NULL, '{}', 'PROJECT', 40)
ON CONFLICT DO NOTHING;

-- 2. REGULAR MEETINGS -------------------------------------------
-- The k-th meeting's day is counted from anchor_date (meeting number
-- anchor_index), so moving "this one and all that follow" only moves the
-- anchor.
CREATE TABLE IF NOT EXISTS meeting_series (
    id                  SERIAL PRIMARY KEY,
    meeting_type        VARCHAR(10) NOT NULL CHECK (meeting_type IN ('BOARD', 'INTERNAL')),
    meeting_type_id     INTEGER REFERENCES meeting_types(id),
    title               VARCHAR(255),
    unit                VARCHAR(5)  NOT NULL CHECK (unit IN ('DAY', 'WEEK', 'MONTH')),
    every               SMALLINT    NOT NULL CHECK (every BETWEEN 1 AND 365),
    pattern             VARCHAR(12) NOT NULL DEFAULT 'SAME' CHECK (pattern IN ('SAME', 'NTH_WEEKDAY', 'LAST_WORKDAY')),
    anchor_date         DATE        NOT NULL,
    anchor_index        INTEGER     NOT NULL DEFAULT 0,
    ends_on             DATE,
    template            JSONB       NOT NULL DEFAULT '{}'::jsonb,   -- time, place, people the next ones start with
    status              VARCHAR(8)  NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ENDED')),
    ended_reason        TEXT,
    created_by          INTEGER NOT NULL REFERENCES users(id),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK ((meeting_type = 'INTERNAL') = (meeting_type_id IS NOT NULL)),
    CHECK (pattern = 'SAME' OR unit = 'MONTH')
);

-- 3. THE MEETING ITSELF -----------------------------------------
DO $$
DECLARE c RECORD;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'company_meetings'::regclass AND conname = 'company_meetings_type_v1101') THEN
        FOR c IN SELECT conname FROM pg_constraint
                 WHERE conrelid = 'company_meetings'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%EGM%' LOOP
            EXECUTE format('ALTER TABLE company_meetings DROP CONSTRAINT %I', c.conname);
        END LOOP;
        ALTER TABLE company_meetings ADD CONSTRAINT company_meetings_type_v1101
            CHECK (meeting_type IN ('AGM', 'EGM', 'BOARD', 'INTERNAL'));
    END IF;
END $$;
ALTER TABLE company_meetings ADD COLUMN IF NOT EXISTS meeting_type_id INTEGER REFERENCES meeting_types(id);
ALTER TABLE company_meetings ADD COLUMN IF NOT EXISTS series_id       INTEGER REFERENCES meeting_series(id);
ALTER TABLE company_meetings ADD COLUMN IF NOT EXISTS series_index    INTEGER;
ALTER TABLE company_meetings ADD COLUMN IF NOT EXISTS project_id      INTEGER REFERENCES projects(id);
ALTER TABLE company_meetings ADD COLUMN IF NOT EXISTS investment_id   INTEGER REFERENCES investments(id);
ALTER TABLE company_meetings ADD COLUMN IF NOT EXISTS agenda_note     TEXT;
ALTER TABLE company_meetings ADD COLUMN IF NOT EXISTS invited_at      TIMESTAMPTZ;   -- INTERNAL: when the invitation went out
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_meetings_internal_v1101') THEN
        ALTER TABLE company_meetings ADD CONSTRAINT company_meetings_internal_v1101
            CHECK ((meeting_type = 'INTERNAL') = (meeting_type_id IS NOT NULL) AND (project_id IS NULL OR investment_id IS NULL));
    END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_company_meetings_type_date ON company_meetings (meeting_type, meeting_type_id, meeting_date);
CREATE UNIQUE INDEX IF NOT EXISTS uq_company_meetings_series ON company_meetings (series_id, series_index) WHERE series_id IS NOT NULL;

-- 4. COMING / NOT COMING ----------------------------------------
ALTER TABLE meeting_attendance ADD COLUMN IF NOT EXISTS answer      VARCHAR(10) CHECK (answer IN ('COMING', 'NOT_COMING'));
ALTER TABLE meeting_attendance ADD COLUMN IF NOT EXISTS answered_at TIMESTAMPTZ;
COMMENT ON COLUMN meeting_attendance.answer IS
    'v1.101.0 — what the person said BEFORE the meeting. Never counted as attendance: status, recorded in the minutes, is final.';

-- 5. DECISIONS AND ACTION POINTS --------------------------------
CREATE TABLE IF NOT EXISTS meeting_decisions (
    id          SERIAL PRIMARY KEY,
    meeting_id  INTEGER NOT NULL REFERENCES company_meetings(id) ON DELETE CASCADE,
    no          SMALLINT NOT NULL,
    decision    TEXT NOT NULL,
    how         VARCHAR(200),                -- "Agreed by all present"
    created_by  INTEGER REFERENCES users(id),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_meeting_decisions_meeting ON meeting_decisions (meeting_id, no);

CREATE TABLE IF NOT EXISTS meeting_actions (
    id           SERIAL PRIMARY KEY,
    meeting_id   INTEGER NOT NULL REFERENCES company_meetings(id) ON DELETE CASCADE,
    no           SMALLINT NOT NULL,
    action       TEXT NOT NULL,
    user_id      INTEGER REFERENCES users(id),
    person_name  VARCHAR(200) NOT NULL,
    due_date     DATE,
    status       VARCHAR(8) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'DONE', 'DROPPED')),
    done_on      DATE,
    done_note    TEXT,
    done_by      INTEGER REFERENCES users(id),
    done_at      TIMESTAMPTZ,
    told_at      TIMESTAMPTZ,                -- when the person was told it is theirs
    reminded_at  TIMESTAMPTZ,                -- the reminder 3 days before
    late_told_at TIMESTAMPTZ,                -- the message once it is late
    created_by   INTEGER REFERENCES users(id),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK ((status = 'OPEN') = (done_at IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_meeting_actions_meeting ON meeting_actions (meeting_id, no);
CREATE INDEX IF NOT EXISTS idx_meeting_actions_open ON meeting_actions (user_id, due_date) WHERE status = 'OPEN';

-- 6. EARLIER AGENDAS AND MINUTES LEFT AS THEY ARE ----------------
CREATE TABLE IF NOT EXISTS meeting_document_choices (
    document_id  INTEGER PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
    decided_by   INTEGER REFERENCES users(id),
    decided_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMIT;
