// ============================================================
// AXIOS CONFIGURATION
// Central HTTP client for all API calls.
// Automatically attaches the auth token to every request
// and handles token expiry globally.
// ============================================================

import axios from 'axios';

const API_BASE_URL = process.env.REACT_APP_API_URL || 'http://localhost:5000/api';

const api = axios.create({
    baseURL: API_BASE_URL,
    headers: {
        'Content-Type': 'application/json',
    },
});

// ============================================================
// REQUEST INTERCEPTOR
// Attaches the JWT token to every outgoing request.
// ============================================================
api.interceptors.request.use(
    (config) => {
        const token = localStorage.getItem('accessToken');
        if (token) {
            config.headers.Authorization = `Bearer ${token}`;
        }
        return config;
    },
    (error) => Promise.reject(error)
);

// ============================================================
// RESPONSE INTERCEPTOR
// Handles token expiry globally.
// If a 401 is received, clears tokens and redirects to login.
// ============================================================
api.interceptors.response.use(
    (response) => {
        // v1.100.0 — System use counts these four forms as finished (utils/usage.js; a number only)
        if (response?.config?.method === 'post') {
            const u = response.config.url || '';
            const task = /\/monthly-calls\/\d+\/pledges$/.test(u) ? 'pledge' : /\/pledges\/\d+\/claims$/.test(u) ? 'paid' : /^\/requisitions$/.test(u) ? 'request' : /^\/(documents|meetings\/resolutions|certificates\/rounds)\/\d+\/sign$/.test(u) ? 'sign' : null;
            if (task) window.dispatchEvent(new CustomEvent('cms:task-finished', { detail: task }));
        }
        // v1.73.0 — a money entry recorded by someone who is not the
        // Treasurer or an Admin is held for approval (HTTP 202,
        // data.held = true). Announce it once, app-wide
        // (components/common/HeldEntryNotice.jsx shows it).
        if (response?.status === 202 && response?.data?.data?.held) {
            try {
                window.dispatchEvent(new CustomEvent('cms:money-held', {
                    detail: { message: response.data.message, id: response.data.data.held_entry_id },
                }));
            } catch (_) { /* older browsers: the page still closes normally */ }
        }
        return response;
    },
    async (error) => {
        const originalRequest = error.config;

        // Only treat a 401 as "your session expired" if there was a
        // session to expire. A visitor on a public page (Login,
        // Register, Forgot/Reset Password) has no accessToken yet —
        // if one of those pages ever calls a protected endpoint by
        // mistake, the resulting 401 should just fail quietly, not
        // hard-redirect the whole app back to /login mid-render.
        const hadToken = !!localStorage.getItem('accessToken');

        // If 401 and we haven't already retried
        if (error.response?.status === 401 && !originalRequest._retry && hadToken) {
            originalRequest._retry = true;

            const refreshToken = localStorage.getItem('refreshToken');
            if (refreshToken) {
                try {
                    const response = await axios.post(
                        `${API_BASE_URL}/auth/refresh`,
                        { refreshToken }
                    );
                    const { accessToken } = response.data.data;
                    localStorage.setItem('accessToken', accessToken);
                    originalRequest.headers.Authorization = `Bearer ${accessToken}`;
                    return api(originalRequest);
                } catch (refreshErr) {
                    // Only treat this as "your refresh token is actually
                    // invalid" when the server said so explicitly
                    // (401/403). If the refresh call itself couldn't
                    // even reach the backend (mid-restart, brief
                    // connectivity blip — refreshErr.response is
                    // undefined for a pure network error), that says
                    // nothing about the refresh token's validity — wiping
                    // the session and hard-redirecting to /login here
                    // would log the user out over a transient blip
                    // rather than a real expiry. Leave the session alone
                    // and let the next request try again.
                    const refreshStatus = refreshErr?.response?.status;
                    if (refreshStatus === 401 || refreshStatus === 403) {
                        localStorage.removeItem('accessToken');
                        localStorage.removeItem('refreshToken');
                        localStorage.removeItem('user');
                        // v1.75.0 — signed out because the password was changed
                        // (or reset) somewhere else: say so on the sign-in page.
                        const revoked = refreshErr?.response?.data?.error === 'SESSION_REVOKED';
                        window.location.href = revoked ? '/login?signedOut=password' : '/login';
                    }
                }
            } else {
                localStorage.removeItem('accessToken');
                localStorage.removeItem('refreshToken');
                localStorage.removeItem('user');
                window.location.href = '/login';
            }
        }

        // v1.95.0 — a signing refused because the person has no valid
        // consent to electronic signatures: open the consent form
        // (components/esign/ESignConsentGate.jsx, mounted in AppLayout).
        // Once they sign it, the same request is sent again, so the
        // signing they started carries on; if they close the form, the
        // request fails with the server's message as before.
        if (error.response?.status === 403 && error.response?.data?.error === 'ESIGN_CONSENT_REQUIRED'
            && originalRequest && !originalRequest._esignRetry && typeof window !== 'undefined' && window.__cmsEsignGate) {
            const signed = await new Promise((resolve) => {
                try {
                    window.dispatchEvent(new CustomEvent('cms:esign-consent-required', {
                        detail: { resolve, message: error.response.data.message, state: error.response.data.details?.state },
                    }));
                } catch (_) { resolve(false); }
            });
            if (signed) {
                originalRequest._esignRetry = true;
                return api(originalRequest);
            }
        }

        // v1.74.0 — the server turned this request away because the
        // system is under maintenance: tell MaintenanceGate to check now
        // (it then shows the maintenance page).
        if (error.response?.status === 503 && error.response?.data?.maintenance) {
            try { window.dispatchEvent(new CustomEvent('cms:maintenance')); } catch (_) {}
        }

        return Promise.reject(error);
    }
);

export default api;