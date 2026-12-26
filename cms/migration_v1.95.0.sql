-- ============================================================
-- MIGRATION v1.95.0 — CONSENT TO ELECTRONIC SIGNATURES, RENEWED
--
-- Requested directly (7 Dec 2026, pending-pack item 11; started
-- 21 Dec 2026):
--   "regularly the system requests the users registers consent of the
--    use of the electronic signatures which forms are kept in the
--    records and accessible in there respective categorisation. the
--    regularity can be yearly or semi-annually. this we can make in the
--    next version update with a revise wording of the template."
-- Confirmed 21 Dec 2026:
--   * renewed every year (the Admin can choose every six months);
--   * without a valid consent nobody signs: the consent form opens
--     first, and the signing carries on once it is signed;
--   * besides the person, the Admin, the Secretary / Assistant
--     Secretary and the Directors see everyone's forms and the register.
--
-- WHAT IS NEW
--   esign_consent_settings  one row: how long a consent lasts (12 or 6
--                           months), the wording (with its version), the
--                           reminder days before it runs out
--   esign_consents          every consent given: the wording as signed,
--                           the signature snapshot, valid until, the
--                           filed form (documents.id), withdrawn or
--                           replaced by a later one, reminders sent
--   document type ESIGN_CONSENT (the filed forms, under
--   Compliance › Consents › E-signature › <year>)
--   Laws: the Electronic Signatures Act and the Data Protection and
--   Privacy Act, cited by the form.
--
-- EXISTING DATA: nobody has a consent yet. Each person is asked the
-- first time they sign after the update (and told once by the system).
-- Documents signed before stay as they are.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. THE SETTINGS AND THE WORDING
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS esign_consent_settings (
    id                INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    period_months     INTEGER      NOT NULL DEFAULT 12 CHECK (period_months IN (6, 12)),
    reminder_days     INTEGER[]    NOT NULL DEFAULT ARRAY[30, 7],
    wording_version   INTEGER      NOT NULL DEFAULT 1,
    wording           TEXT         NOT NULL,
    updated_by        INTEGER      REFERENCES users(id),
    updated_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

INSERT INTO esign_consent_settings (id, wording) VALUES (1, $w$CONSENT TO THE USE OF ELECTRONIC SIGNATURES

I, {signer_name}, {signer_position} of {company}, consent to signing the company's documents and records electronically in the company's management system, as set out below.

1. My electronic signature. My electronic signature is the image of my handwritten signature that I drew or uploaded under My Profile › Signature, applied to a document when I choose to sign it in the system after signing in with my own account (my password and, where it is set up, my two-step verification). A copy of the image is kept with each document I sign, with the date and time, so that a later change of my signature does not alter anything I signed.

2. Same effect as signing on paper. I agree that a document I sign in this way is signed by me and has the same effect as if I had signed it by hand{esign_cite}, and I will not deny that effect only because it was signed electronically.

3. What I may sign. This covers the documents my position in the company allows me to sign, including notices, registers of attendance, forms of proxy, minutes, resolutions, receipts, requisition forms, share certificates and the annual financial statements.

4. Keeping my account to myself. I will not share my password or sign-in codes, and I will tell the Company Secretary or an Administrator at once if I believe someone else has used my account. The company may stop my signing until the matter is settled.

5. Paper stays available. I may ask for any document to be printed for signing by hand instead.

6. My personal data. My signature image, my name and the record of when I signed are kept with the company's records and shown only to those entitled to see them{data_cite}.

7. Period and withdrawal. This consent is valid from {signed_date} until {valid_until} ({period}), and I will be asked to renew it. I may withdraw it at any time in the system; withdrawing does not affect documents I signed before.$w$)
ON CONFLICT (id) DO NOTHING;

-- Every wording ever used, kept (asked 22 Dec 2026: "it should be
-- editable and versions of it also kept"). The settings row holds the
-- one in use; each save adds a version here with who, when and why.
CREATE TABLE IF NOT EXISTS esign_consent_wordings (
    version       INTEGER      PRIMARY KEY,
    wording       TEXT         NOT NULL,
    period_months INTEGER      NOT NULL,
    reason        TEXT,
    created_by    INTEGER      REFERENCES users(id),
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
INSERT INTO esign_consent_wordings (version, wording, period_months, reason)
SELECT wording_version, wording, period_months, 'The first wording (v1.95.0)'
FROM esign_consent_settings WHERE id = 1
ON CONFLICT (version) DO NOTHING;

-- ------------------------------------------------------------
-- 2. THE CONSENTS GIVEN
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS esign_consents (
    id                       SERIAL PRIMARY KEY,
    user_id                  INTEGER      NOT NULL REFERENCES users(id),
    status                   VARCHAR(20)  NOT NULL DEFAULT 'ACTIVE'
                             CHECK (status IN ('ACTIVE', 'RENEWED', 'WITHDRAWN', 'EXPIRED')),
    wording_version          INTEGER      NOT NULL,
    wording_as_signed        TEXT         NOT NULL,       -- the text the person read and signed, filled in
    signed_at                TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    valid_from               DATE         NOT NULL,
    valid_until              DATE         NOT NULL,       -- last day it is valid
    period_months            INTEGER      NOT NULL,
    signature_snapshot_path  TEXT         NOT NULL,
    document_id              INTEGER      REFERENCES documents(id),
    ip_address               VARCHAR(64),
    user_agent               TEXT,
    renewed_by_consent_id    INTEGER      REFERENCES esign_consents(id),
    withdrawn_at             TIMESTAMPTZ,
    withdrawal_reason        TEXT,
    reminded_days            INTEGER[]    NOT NULL DEFAULT ARRAY[]::INTEGER[], -- reminders already sent (days before)
    expiry_notified_at       TIMESTAMPTZ,
    created_at               TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CHECK (valid_until >= valid_from)
);
-- one consent in force per person
CREATE UNIQUE INDEX IF NOT EXISTS uq_esign_consents_active ON esign_consents (user_id) WHERE status = 'ACTIVE';
CREATE INDEX IF NOT EXISTS idx_esign_consents_user ON esign_consents (user_id, signed_at DESC);

-- ------------------------------------------------------------
-- 3. DOCUMENT TYPE ESIGN_CONSENT (each CHECK re-created with the full list)
-- ------------------------------------------------------------
DO $$
DECLARE
    all_types TEXT := $t$'MEETING_MINUTES','MEETING_AGENDA','INVESTMENT_PROPOSAL',
        'FINANCIAL_REPORT_GENERAL','FINANCIAL_REPORT_INDIVIDUAL','RECEIPT','RESOLUTION','CONTRACT',
        'LOAN_AGREEMENT','GRANT_AGREEMENT','AUDITOR_FEEDBACK','AUDIT_REPORT','OTHER','SHARE_CERTIFICATE',
        'NOTICE_OF_MEETING','PROXY_FORM','ATTENDANCE_REGISTER','WRITTEN_RESOLUTION','CERTIFIED_RESOLUTION',
        'BOND_CERTIFICATE','PROJECT_PROPOSAL','PROJECT_REPORT','REQUISITION_FORM','ESIGN_CONSENT'$t$;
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
        AND    pg_get_constraintdef(c.oid) NOT LIKE '%ESIGN_CONSENT%'
    LOOP
        EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
        EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I CHECK (%I IN (%s))', r.tbl, r.conname, r.col, all_types);
    END LOOP;
END $$;

-- ------------------------------------------------------------
-- 4. LAWS (v1.94.0): the two Acts the consent form cites
-- ------------------------------------------------------------
DO $$
DECLARE
    v_act INTEGER;
    v_old INTEGER;
    v_new INTEGER;
BEGIN
    IF to_regclass('public.legal_acts') IS NULL THEN RETURN; END IF;

    INSERT INTO legal_acts (code, short_title, description, sort_order) VALUES
     ('ELECTRONIC_SIGNATURES', 'Electronic Signatures Act', 'The consent to electronic signatures (My Profile › Signature).', 40),
     ('DATA_PROTECTION', 'Data Protection and Privacy Act', 'The consent to electronic signatures: the signature image as personal data.', 50)
    ON CONFLICT (code) DO NOTHING;

    INSERT INTO legal_provisions (act_id, key, title, used_for, sort_order)
    SELECT a.id, v.key, v.title, v.used_for, 10
    FROM (VALUES
      ('ELECTRONIC_SIGNATURES', 'ELECTRONIC_SIGNATURES.SIGNATURE_REQUIREMENT', 'Compliance with a requirement for a signature', 'The consent form: an electronic signature has the effect of a signature.'),
      ('DATA_PROTECTION', 'DATA_PROTECTION.CONSENT', 'Consent to collect or process personal data', 'The consent form: keeping the signature image and the signing record.')
    ) AS v(act, key, title, used_for)
    JOIN legal_acts a ON a.code = v.act
    ON CONFLICT (key) DO NOTHING;

    -- Electronic Signatures Act: Act 7 of 2011 → Cap. 98 (2023); s.4 in both
    SELECT id INTO v_act FROM legal_acts WHERE code = 'ELECTRONIC_SIGNATURES';
    IF NOT EXISTS (SELECT 1 FROM legal_act_versions WHERE act_id = v_act) THEN
        INSERT INTO legal_act_versions (act_id, citation, heading, in_force_from, source, notes, status, adopted_at, decision_reason)
        VALUES (v_act, 'Electronic Signatures Act, 2011', 'THE ELECTRONIC SIGNATURES ACT, 2011', DATE '2011-04-15',
                'Act 7 of 2011 (commenced 15 April 2011).', 'Set up by the v1.95.0 update.', 'ADOPTED', NOW(),
                'Set up by the v1.95.0 update.')
        RETURNING id INTO v_old;
        INSERT INTO legal_act_versions (act_id, citation, heading, in_force_from, source, notes, status, based_on_version_id, submitted_at)
        VALUES (v_act, 'Electronic Signatures Act, Cap. 98', 'THE ELECTRONIC SIGNATURES ACT, CAP. 98', DATE '2023-12-31',
                'Revised Edition of the Laws of Uganda, 2023 — ulii.org/en/akn/ug/act/2011/7.',
                'Prepared by the v1.95.0 update. Check the section number before approving.', 'PENDING_APPROVAL', v_old, NOW())
        RETURNING id INTO v_new;
        INSERT INTO legal_version_sections (version_id, provision_id, reference)
        SELECT x.v, p.id, 's.4' FROM legal_provisions p CROSS JOIN (VALUES (v_old), (v_new)) AS x(v)
        WHERE p.key = 'ELECTRONIC_SIGNATURES.SIGNATURE_REQUIREMENT';
    END IF;

    -- Data Protection and Privacy Act: Act 9 of 2019 → Cap. 97 (2023); s.7
    SELECT id INTO v_act FROM legal_acts WHERE code = 'DATA_PROTECTION';
    IF NOT EXISTS (SELECT 1 FROM legal_act_versions WHERE act_id = v_act) THEN
        INSERT INTO legal_act_versions (act_id, citation, heading, in_force_from, source, notes, status, adopted_at, decision_reason)
        VALUES (v_act, 'Data Protection and Privacy Act, 2019', 'THE DATA PROTECTION AND PRIVACY ACT, 2019', DATE '2019-05-03',
                'Act 9 of 2019.', 'Set up by the v1.95.0 update.', 'ADOPTED', NOW(), 'Set up by the v1.95.0 update.')
        RETURNING id INTO v_old;
        INSERT INTO legal_act_versions (act_id, citation, heading, in_force_from, source, notes, status, based_on_version_id, submitted_at)
        VALUES (v_act, 'Data Protection and Privacy Act, Cap. 97', 'THE DATA PROTECTION AND PRIVACY ACT, CAP. 97', DATE '2023-12-31',
                'Revised Edition of the Laws of Uganda, 2023.',
                'Prepared by the v1.95.0 update. Check the section number before approving.', 'PENDING_APPROVAL', v_old, NOW())
        RETURNING id INTO v_new;
        INSERT INTO legal_version_sections (version_id, provision_id, reference)
        SELECT x.v, p.id, 's.7' FROM legal_provisions p CROSS JOIN (VALUES (v_old), (v_new)) AS x(v)
        WHERE p.key = 'DATA_PROTECTION.CONSENT';
    END IF;
END $$;

COMMENT ON TABLE esign_consent_settings IS
    'v1.95.0 — how long a consent to electronic signatures lasts (12 or 6 months), its wording ({placeholders} filled in when signed) and the reminder days.';
COMMENT ON TABLE esign_consent_wordings IS
    'v1.95.0 — every wording of the consent form, kept: version, text, period, who saved it, when and why. The one in use is also in esign_consent_settings.';
COMMENT ON TABLE esign_consents IS
    'v1.95.0 — every consent to electronic signatures: the wording as signed, the signature snapshot, the period, the filed form. One ACTIVE per person; RENEWED when a new one replaces it, WITHDRAWN by the person, EXPIRED after valid_until. Signing is refused without an ACTIVE one that is still valid.';

COMMIT;
