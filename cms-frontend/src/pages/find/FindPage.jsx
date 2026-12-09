// ============================================================
// FIND A DOCUMENT OR RECORD BY ITS CODE (v1.92.0)
//
// The QR code printed on every document opens <app>/find/<code>. The code
// is the document's Document ID or a reference code (both printed down
// the left margin). Someone who is not signed in signs in first and then
// comes back here. This page asks the server what the code belongs to and
// opens it; the page it opens still checks what this person may see.
//
// The same codes can also be typed into the search box at the top.
// ============================================================

import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { QrCodeIcon } from '@heroicons/react/24/outline';
import PageHeader from '../../components/common/PageHeader';
import { searchAPI } from '../../api/endpoints';
import { getErrorMessage } from '../../utils/helpers';

const FindPage = () => {
    const { code } = useParams();
    const navigate = useNavigate();
    const [state, setState] = useState({ loading: true, hit: null, error: null });

    useEffect(() => {
        let cancelled = false;
        setState({ loading: true, hit: null, error: null });
        searchAPI.resolve(code)
            .then((r) => {
                if (cancelled) return;
                const hit = r.data.data;
                setState({ loading: false, hit, error: null });
                if (hit?.link) navigate(hit.link, { replace: true });
            })
            .catch((err) => { if (!cancelled) setState({ loading: false, hit: null, error: getErrorMessage(err) }); });
        return () => { cancelled = true; };
    }, [code, navigate]);

    return (
        <div className="max-w-xl">
            <PageHeader title="Find by code" subtitle="The code from a printed document or its QR code." />
            <div className="card flex items-start gap-3">
                <QrCodeIcon className="h-8 w-8 text-gray-400 flex-shrink-0" />
                <div className="min-w-0">
                    <p className="font-mono text-sm font-semibold text-gray-900 break-all">{code}</p>
                    {state.loading && <p className="text-sm text-gray-500 mt-1">Looking it up…</p>}
                    {state.hit && (
                        <p className="text-sm text-gray-600 mt-1">
                            {state.hit.kind} {state.hit.reference_code}{state.hit.label ? ` — ${state.hit.label}` : ''}.{' '}
                            <Link className="underline" to={state.hit.link}>Open it</Link>
                        </p>
                    )}
                    {state.error && (
                        <p className="text-sm text-red-700 mt-1">
                            {state.error} Check the code on the document, or try the search box at the top.
                        </p>
                    )}
                </div>
            </div>
        </div>
    );
};

export default FindPage;
