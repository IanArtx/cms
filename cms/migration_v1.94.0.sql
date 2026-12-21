-- ============================================================
-- MIGRATION v1.94.0 — the laws the system cites, in versions that are
-- adopted (an Act and its section numbers can change without losing how
-- the earlier version was numbered); meetings and the calendar kept
-- together; the company's anniversary every year; a calendar view.
--
-- Requested directly (21 Dec 2026), after URSB queried filed documents
-- ("Cite the Companies Act as Cap 106"):
--   "lets make a version of the system that can switch to a current act
--    or a later, including the sectioning where i just have to revise a
--    new development and adopt it in the system without loosing how the
--    later was structured … throughout the system not just in these
--    documents.
--    … if a meeting is scheduled in the system beforehand an event is
--    created automatically with the details and an email is sent to the
--    members expected to attend. This should also work the way around
--    if a scheduled event is a meeting.
--    The company's date of incooperation makes an automatically yearly
--    event. - repeating events don't have to be redundantly shown in the
--    list. We can also adopt a calendar style view as a default option
--    with the list view all selectable"
-- Confirmed the same day:
--   * documents keep the Act they were made under (a document can be
--     re-issued under the Act now adopted);
--   * a new version is prepared by the Secretary / Assistant Secretary /
--     Admin and applies only once a Director approves it (not the person
--     who prepared it);
--   * a meeting gets its calendar event at once; the email goes when the
--     notice is issued (the legal notice);
--   * the anniversary: every member is told on the day.
--
-- WHAT IS NEW
--   legal_acts              the Acts the system cites (Companies Act,
--                           Income Tax Act, Tax Procedures Code Act …)
--   legal_provisions        what the system cites in each Act, by a key
--                           that never changes (COMPANIES.NOTICE …)
--   legal_act_versions      each version of an Act: how it is cited, its
--                           heading, from when it is in force, and its
--                           state DRAFT → PENDING_APPROVAL → ADOPTED →
--                           SUPERSEDED (or REJECTED / WITHDRAWN)
--   legal_version_sections  the section number of each provision in
--                           each version
--   tax_rates.provision_key the provision a tax rate rests on
--   events.source / meeting_id / last_occurrence_notified
--
-- EXISTING DATA
--   Companies Act: "Companies Act, 2012" (the numbers used so far) and
--   "Companies Act, Cap. 106" (the Revised Edition of the Laws of
--   Uganda, 2023). If Meetings › Rules already names Cap. 106 (changed
--   by hand after URSB's query), Cap. 106 is the adopted version at
--   once; otherwise Cap. 106 waits for a Director's approval.
--   Income Tax Act (Cap. 340 numbers used so far → Cap. 338) and Tax
--   Procedures Code Act (2014 → Cap. 343): the new versions wait for a
--   Director's approval.
--   Documents already made keep what they say.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. THE ACTS
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS legal_acts (
    id           SERIAL PRIMARY KEY,
    code         VARCHAR(40)  NOT NULL UNIQUE,
    short_title  VARCHAR(200) NOT NULL,
    description  TEXT,
    sort_order   INTEGER      NOT NULL DEFAULT 100,
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS legal_provisions (
    id           SERIAL PRIMARY KEY,
    act_id       INTEGER      NOT NULL REFERENCES legal_acts(id),
    key          VARCHAR(80)  NOT NULL UNIQUE,
    title        VARCHAR(200) NOT NULL,
    used_for     TEXT,
    built_in     BOOLEAN      NOT NULL DEFAULT TRUE,   -- cited by the system itself
    sort_order   INTEGER      NOT NULL DEFAULT 100,
    created_by   INTEGER      REFERENCES users(id),
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS legal_act_versions (
    id                 SERIAL PRIMARY KEY,
    act_id             INTEGER      NOT NULL REFERENCES legal_acts(id),
    citation           VARCHAR(200) NOT NULL,            -- "Companies Act, Cap. 106"
    heading            VARCHAR(200) NOT NULL,            -- "THE COMPANIES ACT, CAP. 106"
    in_force_from      DATE         NOT NULL,
    source             TEXT,                             -- where it comes from (gazette, revised edition, link)
    notes              TEXT,
    status             VARCHAR(20)  NOT NULL DEFAULT 'DRAFT'
                       CHECK (status IN ('DRAFT', 'PENDING_APPROVAL', 'ADOPTED', 'SUPERSEDED', 'REJECTED', 'WITHDRAWN')),
    based_on_version_id INTEGER     REFERENCES legal_act_versions(id),
    prepared_by        INTEGER      REFERENCES users(id),   -- NULL = set up by the system (v1.94.0 update)
    prepared_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    submitted_by       INTEGER      REFERENCES users(id),
    submitted_at       TIMESTAMPTZ,
    decided_by         INTEGER      REFERENCES users(id),   -- the Director who approved / rejected
    decided_at         TIMESTAMPTZ,
    decision_reason    TEXT,
    adopted_at         TIMESTAMPTZ,
    superseded_at      TIMESTAMPTZ,
    superseded_by_version_id INTEGER REFERENCES legal_act_versions(id),
    updated_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
-- one version of each Act is in use at a time
CREATE UNIQUE INDEX IF NOT EXISTS uq_legal_act_versions_adopted
    ON legal_act_versions (act_id) WHERE status = 'ADOPTED';
-- one version of each Act waits for approval at a time
CREATE UNIQUE INDEX IF NOT EXISTS uq_legal_act_versions_pending
    ON legal_act_versions (act_id) WHERE status = 'PENDING_APPROVAL';

CREATE TABLE IF NOT EXISTS legal_version_sections (
    version_id   INTEGER      NOT NULL REFERENCES legal_act_versions(id),
    provision_id INTEGER      NOT NULL REFERENCES legal_provisions(id),
    reference    VARCHAR(80)  NOT NULL DEFAULT '',     -- "s.144", "s.137(c)", "Schedule 4, Part III"
    note         TEXT,
    PRIMARY KEY (version_id, provision_id)
);

-- ------------------------------------------------------------
-- 2. WHAT THE SYSTEM CITES
-- ------------------------------------------------------------
INSERT INTO legal_acts (code, short_title, description, sort_order) VALUES
 ('COMPANIES', 'Companies Act', 'Meetings, resolutions, minutes, share capital, the annual financial statements.', 10),
 ('INCOME_TAX', 'Income Tax Act', 'Corporate income tax and withholding tax rates (Tax › Settings).', 20),
 ('TAX_PROCEDURES', 'Tax Procedures Code Act', 'Interest on tax paid late.', 30)
ON CONFLICT (code) DO NOTHING;

INSERT INTO legal_provisions (act_id, key, title, used_for, sort_order)
SELECT a.id, v.key, v.title, v.used_for, v.ord
FROM (VALUES
 ('COMPANIES', 'COMPANIES.AGM', 'Annual general meeting', 'Meetings: the warning when more than 15 months pass between AGMs.', 10),
 ('COMPANIES', 'COMPANIES.NOTICE', 'Length of notice for calling meetings', 'Notices, minutes and certified copies: the days of notice; short notice.', 20),
 ('COMPANIES', 'COMPANIES.QUORUM', 'Quorum (general provisions as to meetings and votes)', 'Minutes and the register of attendance: the quorum.', 30),
 ('COMPANIES', 'COMPANIES.PROXY', 'Proxies', 'Notices and forms of proxy.', 40),
 ('COMPANIES', 'COMPANIES.SPECIAL_RESOLUTION', 'Special resolution', 'Notices and resolutions: special resolutions and their majority.', 50),
 ('COMPANIES', 'COMPANIES.RESOLUTION_FILING', 'Registration and copies of certain resolutions', 'Certified copies: filing with the Registrar (URSB).', 60),
 ('COMPANIES', 'COMPANIES.MINUTES', 'Minutes of proceedings of meetings', 'Minutes and certified copies.', 70),
 ('COMPANIES', 'COMPANIES.RETURN_OF_ALLOTMENT', 'Return as to allotment', 'Share capital: the return of allotment within 60 days.', 80),
 ('COMPANIES', 'COMPANIES.SHARES_AT_DISCOUNT', 'Power to issue shares at discount', 'Share capital: no issue below the nominal value.', 90),
 ('COMPANIES', 'COMPANIES.ALTER_SHARE_CAPITAL_NOTICE', 'Notice to the Registrar of a change in share capital', 'Share capital: splitting / consolidating shares and increasing the capital.', 100),
 ('INCOME_TAX', 'INCOME_TAX.CORPORATE_RATE', 'Rate of income tax for companies', 'Tax › Settings: the corporate income tax rate.', 10),
 ('INCOME_TAX', 'INCOME_TAX.WHT_INTEREST', 'Withholding tax on interest paid to residents (incl. government securities)', 'Tax › Settings: tax on interest, treasury bills and bonds, members'' savings interest.', 20),
 ('INCOME_TAX', 'INCOME_TAX.WHT_DIVIDENDS', 'Withholding tax on dividends paid to resident shareholders', 'Tax › Settings and dividends.', 30),
 ('INCOME_TAX', 'INCOME_TAX.INTERNATIONAL_PAYMENTS', 'Tax on international payments (non-residents)', 'Tax › Settings: dividends and interest paid to non-residents.', 40),
 ('INCOME_TAX', 'INCOME_TAX.NON_RESIDENT_SERVICES', 'Payments to non-resident contractors or professionals', 'Tax › Settings: fees paid to non-residents.', 50),
 ('INCOME_TAX', 'INCOME_TAX.WHT_AGENTS', 'Withholding on payments for goods and services (designated agents)', 'Tax › Settings: withholding as a designated agent.', 60),
 ('INCOME_TAX', 'INCOME_TAX.RETURNS', 'Furnishing of returns of income', 'Tax: the deadline of the return.', 70),
 ('TAX_PROCEDURES', 'TAX_PROCEDURES.LATE_PAYMENT_INTEREST', 'Interest on unpaid tax', 'Tax › Settings: interest on tax paid late.', 10)
) AS v(act, key, title, used_for, ord)
JOIN legal_acts a ON a.code = v.act
ON CONFLICT (key) DO NOTHING;

-- ------------------------------------------------------------
-- 3. THE VERSIONS IN USE SO FAR, AND THE REVISED EDITION (2023)
-- ------------------------------------------------------------
-- The Companies Act: is Cap. 106 already named in Meetings › Rules?
DO $$
DECLARE
    v_act   INTEGER;
    v_old   INTEGER;
    v_new   INTEGER;
    v_106   BOOLEAN := FALSE;
BEGIN
    SELECT id INTO v_act FROM legal_acts WHERE code = 'COMPANIES';
    IF EXISTS (SELECT 1 FROM legal_act_versions WHERE act_id = v_act) THEN
        RETURN;   -- already set up
    END IF;
    BEGIN
        SELECT COALESCE(act_name, '') ILIKE '%106%' INTO v_106 FROM governance_settings WHERE id = 1;
    EXCEPTION WHEN undefined_table OR undefined_column THEN v_106 := FALSE;
    END;
    v_106 := COALESCE(v_106, FALSE);

    INSERT INTO legal_act_versions (act_id, citation, heading, in_force_from, source, notes, status, adopted_at,
                                    superseded_at, decision_reason)
    VALUES (v_act, 'Companies Act, 2012', 'THE COMPANIES ACT, 2012', DATE '2013-07-01',
            'Act 1 of 2012 (commenced 1 July 2013).',
            'The section numbers used by the system up to v1.93.0.',
            CASE WHEN v_106 THEN 'SUPERSEDED' ELSE 'ADOPTED' END, NOW(),
            CASE WHEN v_106 THEN NOW() END,
            'In use before v1.94.0 (set up by the update).')
    RETURNING id INTO v_old;

    INSERT INTO legal_act_versions (act_id, citation, heading, in_force_from, source, notes, status, based_on_version_id,
                                    submitted_at, adopted_at, decision_reason)
    VALUES (v_act, 'Companies Act, Cap. 106', 'THE COMPANIES ACT, CAP. 106', DATE '2023-12-31',
            'Revised Edition of the Laws of Uganda, 2023 (the law as at 31 December 2023) — ulii.org/en/akn/ug/act/2012/1/eng@2023-12-31.',
            'Prepared by the v1.94.0 update after URSB asked for the Act to be cited as Cap. 106. Check the section numbers against the revised text and the date from which you cite it.',
            CASE WHEN v_106 THEN 'ADOPTED' ELSE 'PENDING_APPROVAL' END, v_old,
            NOW(), CASE WHEN v_106 THEN NOW() END,
            CASE WHEN v_106 THEN 'Already named in Meetings › Rules before v1.94.0 (set up by the update).' END)
    RETURNING id INTO v_new;
    IF v_106 THEN
        UPDATE legal_act_versions SET superseded_by_version_id = v_new WHERE id = v_old;
    END IF;

    INSERT INTO legal_version_sections (version_id, provision_id, reference)
    SELECT v_old, p.id, x.old_ref FROM (VALUES
        ('COMPANIES.AGM', 's.138'), ('COMPANIES.NOTICE', 's.140'), ('COMPANIES.QUORUM', 's.141'), ('COMPANIES.PROXY', 's.143'),
        ('COMPANIES.SPECIAL_RESOLUTION', 's.148'), ('COMPANIES.RESOLUTION_FILING', 's.150'), ('COMPANIES.MINUTES', 's.152'),
        ('COMPANIES.RETURN_OF_ALLOTMENT', 's.61'), ('COMPANIES.SHARES_AT_DISCOUNT', 's.68'),
        ('COMPANIES.ALTER_SHARE_CAPITAL_NOTICE', 's.72–73')) AS x(key, old_ref)
    JOIN legal_provisions p ON p.key = x.key;

    INSERT INTO legal_version_sections (version_id, provision_id, reference)
    SELECT v_new, p.id, x.new_ref FROM (VALUES
        ('COMPANIES.AGM', 's.134'), ('COMPANIES.NOTICE', 's.136'), ('COMPANIES.QUORUM', 's.137(c)'), ('COMPANIES.PROXY', 's.139'),
        ('COMPANIES.SPECIAL_RESOLUTION', 's.144'), ('COMPANIES.RESOLUTION_FILING', 's.146'), ('COMPANIES.MINUTES', 's.148'),
        ('COMPANIES.RETURN_OF_ALLOTMENT', 's.59'), ('COMPANIES.SHARES_AT_DISCOUNT', 's.65'),
        ('COMPANIES.ALTER_SHARE_CAPITAL_NOTICE', 's.70–71')) AS x(key, new_ref)
    JOIN legal_provisions p ON p.key = x.key;
END $$;

-- The Income Tax Act and the Tax Procedures Code Act
DO $$
DECLARE
    v_act INTEGER;
    v_old INTEGER;
    v_new INTEGER;
BEGIN
    SELECT id INTO v_act FROM legal_acts WHERE code = 'INCOME_TAX';
    IF NOT EXISTS (SELECT 1 FROM legal_act_versions WHERE act_id = v_act) THEN
        INSERT INTO legal_act_versions (act_id, citation, heading, in_force_from, source, notes, status, adopted_at, decision_reason)
        VALUES (v_act, 'Income Tax Act, Cap. 340', 'THE INCOME TAX ACT, CAP. 340', DATE '1997-07-01',
                'Act 11 of 1997, Laws of Uganda (Revised Edition, 2000), as amended.',
                'The section numbers used by the system up to v1.93.0.',
                'ADOPTED', NOW(), 'In use before v1.94.0 (set up by the update).')
        RETURNING id INTO v_old;
        INSERT INTO legal_act_versions (act_id, citation, heading, in_force_from, source, notes, status, based_on_version_id, submitted_at)
        VALUES (v_act, 'Income Tax Act, Cap. 338', 'THE INCOME TAX ACT, CAP. 338', DATE '2023-12-31',
                'Revised Edition of the Laws of Uganda, 2023 — ulii.org/en/akn/ug/act/1997/11.',
                'Prepared by the v1.94.0 update. Check the section numbers against the revised text (and later amendments, e.g. each year''s Income Tax (Amendment) Act) before approving.',
                'PENDING_APPROVAL', v_old, NOW())
        RETURNING id INTO v_new;
        INSERT INTO legal_version_sections (version_id, provision_id, reference)
        SELECT v_old, p.id, x.r FROM (VALUES
            ('INCOME_TAX.CORPORATE_RATE', 'Second Schedule'), ('INCOME_TAX.WHT_INTEREST', 's.117'),
            ('INCOME_TAX.WHT_DIVIDENDS', 's.118'), ('INCOME_TAX.INTERNATIONAL_PAYMENTS', 's.83'),
            ('INCOME_TAX.NON_RESIDENT_SERVICES', 's.85'), ('INCOME_TAX.WHT_AGENTS', 's.119'),
            ('INCOME_TAX.RETURNS', 's.112')) AS x(key, r)
        JOIN legal_provisions p ON p.key = x.key;
        INSERT INTO legal_version_sections (version_id, provision_id, reference)
        SELECT v_new, p.id, x.r FROM (VALUES
            ('INCOME_TAX.CORPORATE_RATE', 's.7 and Schedule 4, Part III'), ('INCOME_TAX.WHT_INTEREST', 's.127'),
            ('INCOME_TAX.WHT_DIVIDENDS', 's.128'), ('INCOME_TAX.INTERNATIONAL_PAYMENTS', 's.82'),
            ('INCOME_TAX.NON_RESIDENT_SERVICES', 's.84'), ('INCOME_TAX.WHT_AGENTS', 's.136'),
            ('INCOME_TAX.RETURNS', 's.118')) AS x(key, r)
        JOIN legal_provisions p ON p.key = x.key;
    END IF;

    SELECT id INTO v_act FROM legal_acts WHERE code = 'TAX_PROCEDURES';
    IF NOT EXISTS (SELECT 1 FROM legal_act_versions WHERE act_id = v_act) THEN
        INSERT INTO legal_act_versions (act_id, citation, heading, in_force_from, source, notes, status, adopted_at, decision_reason)
        VALUES (v_act, 'Tax Procedures Code Act, 2014', 'THE TAX PROCEDURES CODE ACT, 2014', DATE '2016-07-01',
                'Act 14 of 2014 (commenced 1 July 2016).', 'The section numbers used by the system up to v1.93.0.',
                'ADOPTED', NOW(), 'In use before v1.94.0 (set up by the update).')
        RETURNING id INTO v_old;
        INSERT INTO legal_act_versions (act_id, citation, heading, in_force_from, source, notes, status, based_on_version_id, submitted_at)
        VALUES (v_act, 'Tax Procedures Code Act, Cap. 343', 'THE TAX PROCEDURES CODE ACT, CAP. 343', DATE '2023-12-31',
                'Revised Edition of the Laws of Uganda, 2023 — ulii.org/en/akn/ug/act/2014/14.',
                'Prepared by the v1.94.0 update. Check the section numbers before approving.',
                'PENDING_APPROVAL', v_old, NOW())
        RETURNING id INTO v_new;
        INSERT INTO legal_version_sections (version_id, provision_id, reference)
        SELECT v_old, p.id, 's.43' FROM legal_provisions p WHERE p.key = 'TAX_PROCEDURES.LATE_PAYMENT_INTEREST';
        INSERT INTO legal_version_sections (version_id, provision_id, reference)
        SELECT v_new, p.id, 's.42' FROM legal_provisions p WHERE p.key = 'TAX_PROCEDURES.LATE_PAYMENT_INTEREST';
    END IF;
END $$;

-- ------------------------------------------------------------
-- 4. TAX RATES SAY WHICH PROVISION THEY REST ON
-- The reference shown is then taken from the Act's adopted version;
-- legal_reference stays as the free text for a rate without one.
-- ------------------------------------------------------------
ALTER TABLE tax_rates ADD COLUMN IF NOT EXISTS provision_key VARCHAR(80);
UPDATE tax_rates t SET provision_key = m.key
FROM (VALUES
 ('CIT_RATE', 'INCOME_TAX.CORPORATE_RATE'),
 ('WHT_GOV_SECURITIES_SHORT', 'INCOME_TAX.WHT_INTEREST'), ('WHT_GOV_SECURITIES_LONG', 'INCOME_TAX.WHT_INTEREST'),
 ('WHT_INTEREST_RECEIVED', 'INCOME_TAX.WHT_INTEREST'), ('WHT_INTEREST_PAID_RESIDENT', 'INCOME_TAX.WHT_INTEREST'),
 ('WHT_DIVIDEND_RECEIVED', 'INCOME_TAX.WHT_DIVIDENDS'), ('WHT_DIVIDEND_PAID_RESIDENT', 'INCOME_TAX.WHT_DIVIDENDS'),
 ('WHT_DIVIDEND_PAID_NON_RESIDENT', 'INCOME_TAX.INTERNATIONAL_PAYMENTS'), ('WHT_INTEREST_PAID_NON_RESIDENT', 'INCOME_TAX.INTERNATIONAL_PAYMENTS'),
 ('WHT_NON_RESIDENT_SERVICES', 'INCOME_TAX.NON_RESIDENT_SERVICES'), ('WHT_AGENT_PAYMENTS', 'INCOME_TAX.WHT_AGENTS'),
 ('LATE_PAYMENT_INTEREST', 'TAX_PROCEDURES.LATE_PAYMENT_INTEREST')
) AS m(code, key)
WHERE t.code = m.code AND t.provision_key IS NULL;

-- ------------------------------------------------------------
-- 5. EVENTS: where an event comes from
--   MANUAL       made on the Events page
--   MEETING      the calendar entry of a company meeting (follows it)
--   ANNIVERSARY  the company's anniversary (follows the incorporation date)
-- ------------------------------------------------------------
ALTER TABLE events ADD COLUMN IF NOT EXISTS source VARCHAR(20) NOT NULL DEFAULT 'MANUAL';
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'events_source_check') THEN
        ALTER TABLE events ADD CONSTRAINT events_source_check CHECK (source IN ('MANUAL', 'MEETING', 'ANNIVERSARY'));
    END IF;
END $$;
ALTER TABLE events ADD COLUMN IF NOT EXISTS meeting_id INTEGER REFERENCES company_meetings(id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_events_meeting ON events (meeting_id) WHERE meeting_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_events_anniversary ON events (source) WHERE source = 'ANNIVERSARY';
ALTER TABLE events ADD COLUMN IF NOT EXISTS last_occurrence_notified DATE;

COMMENT ON TABLE legal_act_versions IS
    'v1.94.0 — each version of an Act the system cites. One ADOPTED per Act (used for everything new); earlier ones SUPERSEDED but kept, with their section numbers. A version is prepared by the Secretary / Assistant Secretary / Admin and adopted when a Director (not the preparer) approves it.';
COMMENT ON TABLE legal_version_sections IS
    'v1.94.0 — the section number of each provision (legal_provisions.key) in each version of an Act.';
COMMENT ON COLUMN events.source IS
    'v1.94.0 — MANUAL (Events page), MEETING (the calendar entry of company_meetings.id = meeting_id; it follows the meeting), ANNIVERSARY (yearly, from company_settings.incorporation_date).';
COMMENT ON COLUMN events.last_occurrence_notified IS
    'v1.94.0 — the day the members were last told of this repeating event (the anniversary), so they are told once a year.';

COMMIT;
