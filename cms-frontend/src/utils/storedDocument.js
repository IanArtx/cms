// ============================================================
// DOCUMENTS THE SYSTEM MADE ITSELF (v1.102.0, taken out of DocumentsPage)
// Which template draws which saved document. Used when somebody opens one
// and when a backup keeps a copy of it, so both look the same.
// ============================================================
import {
    meetingAgendaTemplate, meetingMinutesTemplate, receiptTemplate, resolutionTemplate, auditorFeedbackTemplate, memberPortfolioTemplate,
    sharePurchaseReceiptTemplate, shareCapitalNoticeTemplate, whtCertificateTemplate, whtAgentNoticeTemplate, taxComputationTemplate, requisitionTemplate,
} from './exportUtils';
import { lifecycleReportTemplate } from './lifecycleReport';
import { GOVERNANCE_RENDERERS, renderGovernanceDocument } from './governanceTemplates';
import { withDocIdentity } from './docIdentity';
import { stampUnused } from './stampUnused';

// v1.70.0 — tax documents, by template_data.notice_kind
const TAX = { WHT_CERTIFICATE: whtCertificateTemplate, WHT_AGENT_STATUS: whtAgentNoticeTemplate, TAX_COMPUTATION: taxComputationTemplate };
const BY_TYPE = {
    MEETING_AGENDA:   meetingAgendaTemplate,
    MEETING_MINUTES:  meetingMinutesTemplate,
    RECEIPT:          receiptTemplate,
    RESOLUTION:       resolutionTemplate,
    AUDITOR_FEEDBACK: auditorFeedbackTemplate,
    // v1.34.0 — only documents made before v1.46.0 are of this type
    FINANCIAL_REPORT_INDIVIDUAL: memberPortfolioTemplate,
    REQUISITION_FORM: requisitionTemplate,     // v1.87.0
    LIFECYCLE_REPORT: lifecycleReportTemplate, // v1.98.2
};
// v1.79.0 — meeting documents carry doc_kind and come first, because their
// types also have the older templates above. A final documentation has a
// doc_kind too, but its own template (until v1.101.0 it opened empty here).
export const templateFor = (type, data) => (GOVERNANCE_RENDERERS[data?.doc_kind] ? renderGovernanceDocument
    : data?.receipt_kind === 'SHARE_PURCHASE' ? sharePurchaseReceiptTemplate   // v1.65.0
        : data?.notice_kind === 'SHARE_CAPITAL_CHANGE' ? shareCapitalNoticeTemplate // v1.69.0
            : TAX[data?.notice_kind] || BY_TYPE[type] || null);

// { document_type, template_data, reference_code, public_id, unused_status, signatures, stamps } -> HTML, or null
export const drawStored = (d) => {
    const template = templateFor(d.document_type, d.template_data);
    if (!template) return null;
    const data = { ...d.template_data, ...(d.signatures ? { signatures: d.signatures } : {}), ...(d.stamps ? { stamps: d.stamps } : {}) };
    // v1.92.0 — its number and Document ID go into the letterhead, the margin and the QR code
    const html = withDocIdentity({ reference: d.reference_code, publicId: d.public_id }, () => template(data));
    return d.unused_status === 'CONFIRMED' ? stampUnused(html) : html; // v1.98.0
};
