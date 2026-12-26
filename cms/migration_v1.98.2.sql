-- ============================================================
-- MIGRATION v1.98.2 — DOCUMENTATION OF PROJECTS, CAPITAL GOALS AND
-- INVESTMENTS AT ANY STAGE, AND A FINAL ONE AT THE END
--
-- Requested 26 Dec 2026: "I would like that each project, capital goal
-- and investment can produce a detailed documentation of it at any stage
-- of its lifetime and a final documentation when it's completed,
-- cancelled or terminated."
--
--   1. lifecycle_reports: every documentation kept in Documents: copies
--      made along the way, and the final one (one in force per record).
--   2. Document type LIFECYCLE_REPORT.
--
-- The system files the final documentation of what has already ended the
-- first time it runs afterwards. Nothing in the books changes. Safe to
-- run more than once.
-- ============================================================

BEGIN;

CREATE TABLE IF NOT EXISTS lifecycle_reports (
    id                SERIAL PRIMARY KEY,
    record_kind       VARCHAR(20)  NOT NULL CHECK (record_kind IN ('PROJECT', 'CAPITAL_GOAL', 'INVESTMENT', 'MMF')),
    record_id         INTEGER      NOT NULL,
    stage             VARCHAR(10)  NOT NULL CHECK (stage IN ('COPY', 'FINAL')),
    document_id       INTEGER      NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    status_then       VARCHAR(30)  NOT NULL,
    ended_on          DATE,
    fingerprint       VARCHAR(64)  NOT NULL,
    note              TEXT,
    prepared_by       INTEGER REFERENCES users(id),
    prepared_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    superseded_at     TIMESTAMPTZ,
    superseded_reason TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_lifecycle_reports_final ON lifecycle_reports (record_kind, record_id)
    WHERE stage = 'FINAL' AND superseded_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_lifecycle_reports_record ON lifecycle_reports (record_kind, record_id, id DESC);
COMMENT ON TABLE lifecycle_reports IS
    'v1.98.2 — documentation of a project, capital goal, investment or money market fund kept in Documents. The content is the snapshot in documents.template_data; fingerprint tells whether a figure changed since.';

DO $$
DECLARE
    all_types TEXT := $t$'MEETING_MINUTES','MEETING_AGENDA','INVESTMENT_PROPOSAL',
        'FINANCIAL_REPORT_GENERAL','FINANCIAL_REPORT_INDIVIDUAL','RECEIPT','RESOLUTION','CONTRACT',
        'LOAN_AGREEMENT','GRANT_AGREEMENT','AUDITOR_FEEDBACK','AUDIT_REPORT','OTHER','SHARE_CERTIFICATE',
        'NOTICE_OF_MEETING','PROXY_FORM','ATTENDANCE_REGISTER','WRITTEN_RESOLUTION','CERTIFIED_RESOLUTION',
        'BOND_CERTIFICATE','PROJECT_PROPOSAL','PROJECT_REPORT','REQUISITION_FORM','ESIGN_CONSENT','LIFECYCLE_REPORT'$t$;
    r RECORD;
BEGIN
    FOR r IN
        SELECT c.conrelid::regclass::text AS tbl, c.conname,
               CASE WHEN c.conrelid = 'document_templates'::regclass THEN 'template_type' ELSE 'document_type' END AS col
        FROM   pg_constraint c
        WHERE  c.contype = 'c'
        AND    c.conrelid IN ('documents'::regclass, 'document_templates'::regclass,
                              'signature_requirements'::regclass, 'document_stamp_requirements'::regclass)
        AND    pg_get_constraintdef(c.oid) LIKE '%MEETING_MINUTES%'
        AND    pg_get_constraintdef(c.oid) NOT LIKE '%LIFECYCLE_REPORT%'
    LOOP
        EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
        EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I CHECK (%I IN (%s))', r.tbl, r.conname, r.col, all_types);
    END LOOP;
END $$;

COMMIT;
