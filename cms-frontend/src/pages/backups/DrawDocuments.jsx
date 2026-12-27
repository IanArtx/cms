// ============================================================
// DRAW DOCUMENTS (v1.102.0) — /draw-documents
// Used by the server while it makes a backup: it opens this empty page and
// hands over a document; the page gives back the document as it looks in
// the system. The page itself reads nothing and shows nothing.
// ============================================================
import { useEffect } from 'react';
import { useBranding } from '../../contexts/BrandingContext';
import { drawStored } from '../../utils/storedDocument';

const DrawDocuments = () => {
    const { loading } = useBranding();
    useEffect(() => {
        if (loading) return undefined; // the letterhead first
        window.cmsDrawDocument = (d) => drawStored(d);
        return () => { delete window.cmsDrawDocument; };
    }, [loading]);
    return <p style={{ padding: 24 }}>This page is used by the system itself.</p>;
};
export default DrawDocuments;
