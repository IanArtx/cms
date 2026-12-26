// ============================================================
// EVENTS PAGE
// Shows all company events with approval and notification.
// ============================================================

import { useState, useEffect, useCallback } from 'react';
import { eventsAPI, categoriesAPI, usersAPI, settingsAPI, meetingsAPI } from '../../api/endpoints';
import { formatDateTime, formatDate, getErrorMessage } from '../../utils/helpers';
import PageHeader from '../../components/common/PageHeader';
import DataTable from '../../components/common/DataTable';
import ErrorMessage from '../../components/common/ErrorMessage';
import StatusBadge from '../../components/common/StatusBadge';
import { useAuth } from '../../contexts/AuthContext';
import { useConfirm } from '../../contexts/ConfirmContext';
import { PlusIcon, CheckIcon, XMarkIcon, ArrowDownTrayIcon, PencilIcon, ClockIcon, FlagIcon, VideoCameraIcon, ArrowPathIcon, BuildingOffice2Icon, CalendarDaysIcon, ListBulletIcon } from '@heroicons/react/24/outline';
import { eventTemplate, printDocument } from '../../utils/exportUtils';
import DocumentPreviewModal from '../../components/common/DocumentPreviewModal';
import { useNewParam } from '../../hooks/useNewParam'; // v1.71.0 — "+ New" menu
import useFormDraft from '../../hooks/useFormDraft'; // v1.81.0 — unfinished forms kept
import DraftNotice from '../../components/common/DraftNotice';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Modal } from '../meetings/meetingUi';
import EventsCalendar from './EventsCalendar'; // v1.94.0 — calendar view (the default)

const BLANK_EVENT_FORM = {
    event_type_id: '', category_id: '', title: '',
    description: '', location: '', event_date: '',
    end_date: '', recurrence: 'NONE',
    // v1.63.0 — online meeting
    is_online: false, meeting_link: '',
    // v1.63.0 — notification audience (create only — see routes/events.js:
    // "Recipients/notifications aren't editable here — cancel and
    // recreate if those need to change")
    notify_all_users: false, notify_role_ids: [], notify_user_ids: [],
    // v1.94.0 — an event of the type "Meeting" may be a company meeting
    company_meeting_type: '',
};

// ============================================================
// CREATE / EDIT EVENT MODAL
// ============================================================
const CreateEventModal = ({
    isOpen, onClose, onSuccess, categories, eventTypes, editingRecord,
    roles, allUsers, googleStatus, canRunMeetings,
}) => {
    const [form, setForm] = useState(BLANK_EVENT_FORM);
    const [loading, setLoading] = useState(false);
    const [error,   setError]   = useState(null);
    const isEdit = !!editingRecord;

    useEffect(() => {
        if (editingRecord) {
            setForm({
                event_type_id: editingRecord.event_type_id || '',
                category_id: editingRecord.category_id || '',
                title: editingRecord.title || '',
                description: editingRecord.description || '',
                location: editingRecord.location || '',
                event_date: editingRecord.event_date ? editingRecord.event_date.slice(0, 16) : '',
                end_date: editingRecord.end_date ? editingRecord.end_date.slice(0, 16) : '',
                recurrence: editingRecord.recurrence || 'NONE',
                is_online: !!editingRecord.is_online,
                // Only offered back for editing when it was typed in by
                // hand — an auto-created Google link stays managed by
                // the backend's own create/reconcile/delete flow, not
                // hand-edited here (clearing is_online, or the field
                // below, is still how you detach it).
                meeting_link: editingRecord.meeting_provider === 'MANUAL' ? (editingRecord.meeting_link || '') : '',
                notify_all_users: !!editingRecord.notify_all_users, notify_role_ids: [], notify_user_ids: [],
            });
        } else {
            setForm(BLANK_EVENT_FORM);
        }
    }, [editingRecord, isOpen]);

    // v1.81.0 — unfinished input kept and put back
    const draft = useFormDraft(editingRecord ? `event:edit:${editingRecord.id}` : 'event:new', form, setForm, {
        enabled: isOpen, title: editingRecord ? 'Edit event' : 'New event', page: editingRecord ? '/events' : '/events?new=1',
    });

    if (!isOpen) return null;

    const handleSubmit = async (e) => {
        e.preventDefault();
        setLoading(true);
        setError(null);
        try {
            if (isEdit) {
                // meeting_link is deliberately OMITTED (undefined) rather
                // than sent as '' when the event already has a Google-
                // created meeting and the field was left blank — the
                // backend treats meeting_link !== undefined as "this
                // changed," so sending '' there would read as "clear the
                // link," delete the existing Calendar event, and
                // immediately recreate a brand new one on every edit that
                // touches nothing but the title or date. Only actually
                // typing a replacement link, or editing an event that
                // never had a Google-created one, should send a value.
                const hadGoogleMeeting = editingRecord.meeting_provider === 'GOOGLE_MEET';
                const meetingLinkForUpdate = !form.is_online
                    ? ''
                    : (form.meeting_link || (hadGoogleMeeting ? undefined : ''));
                await eventsAPI.update(editingRecord.id, {
                    event_type_id: form.event_type_id,
                    category_id: form.category_id,
                    title: form.title,
                    description: form.description,
                    location: form.location,
                    event_date: form.event_date ? new Date(form.event_date).toISOString() : undefined,
                    end_date: form.end_date ? new Date(form.end_date).toISOString() : undefined,
                    recurrence: form.recurrence,
                    is_online: form.is_online,
                    meeting_link: meetingLinkForUpdate,
                    notify_all_users: form.notify_all_users,
                });
            } else {
                const notifications = [
                    ...form.notify_role_ids.map(role_id => ({ role_id, notification_type: 'EMAIL' })),
                    ...form.notify_user_ids.map(user_id => ({ user_id, notification_type: 'EMAIL' })),
                ];
                const { company_meeting_type: cmType, ...rest } = form;
                const r = await eventsAPI.create({
                    ...rest,
                    // v1.94.0 — sent as an exact moment (the backend files a
                    // company meeting by its Kampala date and time)
                    event_date: form.event_date ? new Date(form.event_date).toISOString() : form.event_date,
                    end_date: form.end_date ? new Date(form.end_date).toISOString() : undefined,
                    meeting_link: form.is_online ? (form.meeting_link || undefined) : undefined,
                    notifications,
                    ...(cmType ? { company_meeting: { meeting_type: cmType }, recurrence: 'NONE' } : {}),
                });
                if (cmType) onSuccess(r.data.message);
            }
            draft.clear();
            onSuccess();
            onClose();
            setForm(BLANK_EVENT_FORM);
        } catch (err) {
            setError(getErrorMessage(err));
        } finally {
            setLoading(false);
        }
    };

    const eventCategories = categories.filter(c => c.module === 'EVENT');
    const isMeetingType = (() => {
        const t = eventTypes.find(x => String(x.id) === String(form.event_type_id));
        return !!t && (t.abbreviation === 'MTG' || t.name === 'Meeting');
    })();
    const toggleRole = (roleId) => setForm(p => ({
        ...p,
        notify_role_ids: p.notify_role_ids.includes(roleId)
            ? p.notify_role_ids.filter(id => id !== roleId)
            : [...p.notify_role_ids, roleId],
    }));
    const toggleUser = (userId) => setForm(p => ({
        ...p,
        notify_user_ids: p.notify_user_ids.includes(userId)
            ? p.notify_user_ids.filter(id => id !== userId)
            : [...p.notify_user_ids, userId],
    }));

    return (
        <div className="fixed inset-0 z-50 overflow-y-auto">
            <div className="fixed inset-0 bg-black bg-opacity-40" onClick={onClose} />
            <div className="flex min-h-full items-center justify-center p-4">
                <div className="relative bg-white rounded-xl shadow-xl
                    max-w-lg w-full p-6">
                    <h2 className="text-lg font-semibold text-gray-900 mb-4">
                        {isEdit ? 'Edit Event' : 'Create Event'}
                    </h2>
                    <DraftNotice draft={draft} className="mb-4" />
                    {error && (
                        <div className="mb-4">
                            <ErrorMessage message={error} onDismiss={() => setError(null)} />
                        </div>
                    )}
                    <form onSubmit={handleSubmit} className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                                <label className="label">Event Type *</label>
                                <select className="input" value={form.event_type_id}
                                    onChange={e => setForm(p => ({
                                        ...p, event_type_id: e.target.value }))}
                                    required>
                                    <option value="">Select type...</option>
                                    {eventTypes.map(t => (
                                        <option key={t.id} value={t.id}>{t.name}</option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="label">Category *</label>
                                <select className="input" value={form.category_id}
                                    onChange={e => setForm(p => ({
                                        ...p, category_id: e.target.value }))}
                                    required>
                                    <option value="">Select category...</option>
                                    {eventCategories.map(c => (
                                        <option key={c.id} value={c.id}>
                                            {c.full_path || c.name}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        {/* v1.94.0 — an event that is a company meeting */}
                        {!isEdit && isMeetingType && canRunMeetings && (
                            <div className="border border-primary-200 bg-primary-50/40 rounded-lg p-3">
                                <label className="label">Is this a company meeting?</label>
                                <select className="input" value={form.company_meeting_type}
                                    onChange={e => setForm(p => ({ ...p, company_meeting_type: e.target.value }))}>
                                    <option value="">No — just an event in the calendar</option>
                                    <option value="AGM">Yes — Annual General Meeting</option>
                                    <option value="EGM">Yes — Extraordinary General Meeting</option>
                                    <option value="BOARD">Yes — Board meeting</option>
                                </select>
                                {/* v1.101.0 */}
                                {!form.company_meeting_type && <p className="text-xs text-gray-600 mt-2 mb-0">A members' meeting, management meeting, finance review or project meeting, once or regular: <Link to="/meetings/new" className="underline font-semibold">plan it under Meetings</Link>. It comes into the calendar by itself.</p>}
                                {form.company_meeting_type && (
                                    <p className="text-xs text-gray-600 mt-2">
                                        The meeting is made under Meetings and resolutions with this date, time and place, and this
                                        calendar entry follows it. Set its agenda and issue the notice there — everyone on its register is
                                        emailed with the notice. (No separate approval of the event is needed.)
                                    </p>
                                )}
                            </div>
                        )}

                        <div>
                            <label className="label">Title *</label>
                            <input type="text" className="input" value={form.title}
                                onChange={e => setForm(p => ({
                                    ...p, title: e.target.value }))}
                                required />
                        </div>

                        <div>
                            <label className="label">Location</label>
                            <input type="text" className="input" value={form.location}
                                onChange={e => setForm(p => ({
                                    ...p, location: e.target.value }))} />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                                <label className="label">Event Date *</label>
                                <input type="datetime-local" className="input"
                                    value={form.event_date}
                                    onChange={e => setForm(p => ({
                                        ...p, event_date: e.target.value }))}
                                    required />
                            </div>
                            <div>
                                <label className="label">End Date</label>
                                <input type="datetime-local" className="input"
                                    value={form.end_date}
                                    onChange={e => setForm(p => ({
                                        ...p, end_date: e.target.value }))} />
                            </div>
                        </div>

                        {!form.company_meeting_type && <div>
                            <label className="label">Repeats</label>
                            <select className="input" value={form.recurrence}
                                onChange={e => setForm(p => ({
                                    ...p, recurrence: e.target.value }))}>
                                {[['NONE', 'Does not repeat'], ['DAILY', 'Every day'], ['WEEKLY', 'Every week'], ['MONTHLY', 'Every month'], ['ANNUALLY', 'Every year']].map(([r, l]) => (
                                    <option key={r} value={r}>{l}</option>
                                ))}
                            </select>
                            {form.recurrence !== 'NONE' && (
                                <p className="text-[11px] text-gray-400 mt-1">Listed once (with its next date); the calendar shows every date.</p>
                            )}
                        </div>}

                        <div>
                            <label className="label">Description</label>
                            <textarea className="input" rows={2}
                                value={form.description}
                                onChange={e => setForm(p => ({
                                    ...p, description: e.target.value }))} />
                        </div>

                        {/* v1.63.0 — online meeting */}
                        <div className="border border-gray-200 rounded-lg p-3">
                            <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
                                <input type="checkbox" checked={form.is_online}
                                    onChange={e => setForm(p => ({ ...p, is_online: e.target.checked }))} />
                                <VideoCameraIcon className="h-4 w-4 text-gray-400" />
                                This is an online event (or has people attending online)
                            </label>
                            {form.is_online && (
                                <div className="mt-3">
                                    {googleStatus?.connected ? (
                                        <p className="text-xs text-gray-500">
                                            A Google Meet link will be created automatically when this event is
                                            {isEdit ? ' saved' : ' created'}. Leave the field below blank for that,
                                            or paste your own link instead.
                                        </p>
                                    ) : (
                                        <p className="text-xs text-amber-600">
                                            Google Calendar isn't connected (Settings &gt; Integrations) — paste a
                                            meeting link below by hand.
                                        </p>
                                    )}
                                    <input type="url" className="input mt-2" placeholder="https://meet.google.com/..."
                                        value={form.meeting_link}
                                        onChange={e => setForm(p => ({ ...p, meeting_link: e.target.value }))} />
                                </div>
                            )}
                        </div>

                        {/* v1.63.0 — notification audience. Individual/role
                            recipients are create-only (see routes/events.js's
                            own comment on why editEvent doesn't touch them);
                            "Notify Everyone" is a plain flag on the event
                            itself, so it stays editable either way. */}
                        {!form.company_meeting_type && <div className="border border-gray-200 rounded-lg p-3 space-y-3">
                            <p className="text-sm font-medium text-gray-700">
                                Notify by email once approved
                            </p>
                            <label className="flex items-center gap-2 text-sm text-gray-700">
                                <input type="checkbox" checked={form.notify_all_users}
                                    onChange={e => setForm(p => ({ ...p, notify_all_users: e.target.checked }))} />
                                Everyone (every active member, any role)
                            </label>

                            {!isEdit && !form.notify_all_users && (
                                <>
                                    <div>
                                        <p className="text-xs text-gray-500 mb-1">By role</p>
                                        <div className="flex flex-wrap gap-2">
                                            {roles.map(r => (
                                                <label key={r.id}
                                                    className={`px-2.5 py-1 rounded-full text-xs font-medium cursor-pointer border
                                                        ${form.notify_role_ids.includes(r.id)
                                                            ? 'bg-primary-700 text-white border-primary-700'
                                                            : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'}`}
                                                >
                                                    <input type="checkbox" className="hidden"
                                                        checked={form.notify_role_ids.includes(r.id)}
                                                        onChange={() => toggleRole(r.id)} />
                                                    {r.name}
                                                </label>
                                            ))}
                                        </div>
                                    </div>
                                    <div>
                                        <p className="text-xs text-gray-500 mb-1">Individual selection</p>
                                        <select multiple className="input h-28"
                                            value={form.notify_user_ids.map(String)}
                                            onChange={e => {
                                                const ids = Array.from(e.target.selectedOptions, o => parseInt(o.value));
                                                setForm(p => ({ ...p, notify_user_ids: ids }));
                                            }}
                                        >
                                            {allUsers.map(u => (
                                                <option key={u.id} value={u.id}>
                                                    {u.first_name} {u.last_name}
                                                </option>
                                            ))}
                                        </select>
                                        <p className="text-[11px] text-gray-400 mt-1">
                                            Ctrl/Cmd-click (or Shift-click) to select more than one.
                                        </p>
                                    </div>
                                </>
                            )}
                            {isEdit && (
                                <p className="text-xs text-gray-400">
                                    Individual/role recipients can only be set when an event is first created —
                                    cancel and recreate this event if those need to change.
                                </p>
                            )}
                        </div>}

                        <div className="flex justify-end gap-3 pt-2">
                            <button type="button" onClick={onClose}
                                className="btn-secondary">Cancel</button>
                            <button type="submit" disabled={loading}
                                className="btn-primary">
                                {loading ? 'Saving...' : (isEdit ? 'Save Changes' : 'Create Event')}
                            </button>
                        </div>
                    </form>
                </div>
            </div>
        </div>
    );
};

// ============================================================
// EXTEND EVENT MODAL (v1.28.3)
// Pushes an already-approved event's date(s) further out. Dates can
// only move later than what's already set — this extends the event,
// it doesn't reschedule it.
// ============================================================
const ExtendEventModal = ({ isOpen, onClose, onSuccess, event }) => {
    const [eventDate, setEventDate] = useState('');
    const [endDate, setEndDate] = useState('');
    const [reason, setReason] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);

    useEffect(() => {
        if (isOpen && event) {
            setEventDate(event.event_date ? event.event_date.slice(0, 16) : '');
            setEndDate(event.end_date ? event.end_date.slice(0, 16) : '');
            setReason('');
            setError(null);
        }
    }, [isOpen, event]);

    if (!isOpen || !event) return null;

    const handleSubmit = async (e) => {
        e.preventDefault();
        setLoading(true);
        setError(null);
        try {
            await eventsAPI.extend(event.id, {
                event_date: eventDate ? new Date(eventDate).toISOString() : undefined,
                end_date: endDate ? new Date(endDate).toISOString() : undefined,
                reason: reason || undefined,
            });
            onSuccess();
            onClose();
        } catch (err) {
            setError(getErrorMessage(err));
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 overflow-y-auto">
            <div className="fixed inset-0 bg-black bg-opacity-40" onClick={onClose} />
            <div className="flex min-h-full items-center justify-center p-4">
                <div className="relative bg-white rounded-xl shadow-xl max-w-lg w-full p-6">
                    <h2 className="text-lg font-semibold text-gray-900 mb-1">Extend Event</h2>
                    <p className="text-sm text-gray-400 mb-4">
                        Push "{event.title}" further out. New dates can only be later than
                        what's currently set — everyone originally notified will be told
                        about the change.
                    </p>
                    {error && (
                        <div className="mb-4">
                            <ErrorMessage message={error} onDismiss={() => setError(null)} />
                        </div>
                    )}
                    <form onSubmit={handleSubmit} className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                                <label className="label">New Event Date</label>
                                <input type="datetime-local" className="input"
                                    min={event.event_date ? event.event_date.slice(0, 16) : undefined}
                                    value={eventDate}
                                    onChange={e => setEventDate(e.target.value)} />
                            </div>
                            <div>
                                <label className="label">New End Date</label>
                                <input type="datetime-local" className="input"
                                    min={(event.end_date || event.event_date || '').slice(0, 16)}
                                    value={endDate}
                                    onChange={e => setEndDate(e.target.value)} />
                            </div>
                        </div>
                        <div>
                            <label className="label">Reason (optional)</label>
                            <input type="text" className="input" value={reason}
                                placeholder="e.g. venue became unavailable"
                                onChange={e => setReason(e.target.value)} />
                        </div>
                        <div className="flex justify-end gap-3 pt-2">
                            <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
                            <button type="submit" disabled={loading} className="btn-primary">
                                {loading ? 'Extending...' : 'Extend Event'}
                            </button>
                        </div>
                    </form>
                </div>
            </div>
        </div>
    );
};

// ============================================================
// MAIN EVENTS PAGE
// ============================================================
const REPEAT_LABEL = { DAILY: 'every day', WEEKLY: 'every week', MONTHLY: 'every month', ANNUALLY: 'every year' };

const EventsPage = () => {
    const { hasPermission, hasRole, user } = useAuth();
    // v1.94.0 — calendar (default) or list, kept in the address (?view=list)
    const [searchParams, setSearchParams] = useSearchParams();
    const view = searchParams.get('view') === 'list' ? 'list' : 'calendar';
    const setView = (v) => { const p = new URLSearchParams(searchParams); if (v === 'list') p.set('view', 'list'); else p.delete('view'); setSearchParams(p, { replace: true }); };
    const [notice, setNotice] = useState(null);
    const [reloadKey, setReloadKey] = useState(0);
    const canRunMeetings = hasPermission('MEETING_MANAGE') || hasRole(['Admin', 'Director', 'Secretary', 'Assistant Secretary']);
    const confirm = useConfirm();
    const [events,      setEvents]      = useState([]);
    const [categories,  setCategories]  = useState([]);
    const [eventTypes,  setEventTypes]  = useState([]);
    const [pagination,  setPagination]  = useState(null);
    const [loading,     setLoading]     = useState(true);
    const [error,       setError]       = useState(null);
    const [page,        setPage]        = useState(1);
    const [showCreate,  setShowCreate]  = useState(false);
    // v1.71.0 — opened from the "+ New" menu (?new=1)
    useNewParam(() => {
        if (hasPermission('EVENT_CREATE')) { setEditingRecord(null); setShowCreate(true); }
    });
    const [editingRecord, setEditingRecord] = useState(null);
    const [actionLoading, setActionLoading] = useState(null);
    const [preview, setPreview] = useState(null);
    const [extendingRecord, setExtendingRecord] = useState(null);
    // v1.63.0 — audience picker (roles/users) + Google connection status,
    // for the online-meeting + notify-audience fields on the create/edit modal
    const [roles,        setRoles]        = useState([]);
    const [allUsers,     setAllUsers]     = useState([]);
    const [googleStatus, setGoogleStatus] = useState(null);

    const isSystem = (row) => row.source && row.source !== 'MANUAL'; // v1.94.0 — follows its meeting / the incorporation date
    const canEdit = (row) =>
        !isSystem(row) && row.status === 'DRAFT' &&
        (row.created_by === user?.id || hasPermission('EVENT_APPROVE'));

    const openEditModal = (row) => {
        setEditingRecord(row);
        setShowCreate(true);
    };

    const closeModal = () => {
        setShowCreate(false);
        setEditingRecord(null);
    };

    // Filter state
    const [statusFilter, setStatusFilter] = useState('');

    const loadEvents = useCallback(async () => {
        try {
            setLoading(true);
            const params = { page, limit: 20 };
            if (statusFilter) params.status = statusFilter;
            const res = await eventsAPI.getAll(params);
            setEvents(res.data.data);
            setPagination(res.data.meta?.pagination);
        } catch (err) {
            setError(getErrorMessage(err));
        } finally {
            setLoading(false);
        }
    }, [page, statusFilter]);

    useEffect(() => {
        loadEvents();
        categoriesAPI.getAll({ flat: true }).then(r => setCategories(r.data.data)).catch(() => {});
        eventsAPI.getTypes().then(r => setEventTypes(r.data.data)).catch(() => {});
        // v1.63.0 — Google connection status is safe/lightweight for
        // anyone to fetch (no secrets in the response — see
        // settingsController.getGoogleStatus); roles/all-users are only
        // needed by someone who can actually create an event, and the
        // full user list additionally requires USER_VIEW_ALL server-side
        // (a Secretary may not have it) — best-effort, an empty list
        // just means the individual-selection picker has nothing to
        // offer, role/everyone targeting still works.
        settingsAPI.getGoogleStatus().then(r => setGoogleStatus(r.data.data)).catch(() => {});
        if (hasPermission('EVENT_CREATE')) {
            usersAPI.getAllRoles().then(r => setRoles(r.data.data)).catch(() => {});
            // v1.69.1 — names-only directory (GET /users needs USER_VIEW_ALL)
            usersAPI.getDirectory().then(r => setAllUsers(r.data.data)).catch(() => {});
        }
    }, [loadEvents, hasPermission]);

    const handleApprove = async (id) => {
        setActionLoading(id);
        try {
            await eventsAPI.approve(id);
            loadEvents();
        } catch (err) {
            setError(getErrorMessage(err));
        } finally {
            setActionLoading(null);
        }
    };

    const handleCancel = async (id) => {
        const reason = await confirm({
            title: 'Cancel Event',
            message: 'Enter reason for cancellation:',
            requireInput: true,
            confirmLabel: 'Cancel Event',
            danger: true,
        });
        if (!reason) return;
        setActionLoading(id);
        try {
            await eventsAPI.cancel(id, { reason });
            loadEvents();
        } catch (err) {
            setError(getErrorMessage(err));
        } finally {
            setActionLoading(null);
        }
    };

    // v1.94.0 — an event of the type "Meeting" made a company meeting
    // v1.101.0 — of any type; an AGM, EGM or board meeting keeps its own way
    const navigate = useNavigate();
    const [making, setMaking] = useState(null);
    const [ownTypes, setOwnTypes] = useState([]);
    useEffect(() => { meetingsAPI.getTypes().then(r => setOwnTypes(r.data.data.types.filter(t => t.can_call))).catch(() => {}); }, []);
    const handleMakeMeeting = async (row, kind) => {
        if (/^\d+$/.test(kind)) { navigate(`/meetings/new?type=${kind}&event=${row.id}`); return; }
        setMaking(null);
        setActionLoading(row.id);
        try {
            const r = await eventsAPI.makeMeeting(row.id, { meeting_type: kind });
            setNotice(r.data.message);
            loadEvents(); setReloadKey(k => k + 1);
        } catch (err) {
            setError(getErrorMessage(err));
        } finally {
            setActionLoading(null);
        }
    };

    const handleComplete = async (id) => {
        const ok = await confirm({
            title: 'Complete Event',
            message: 'Mark this event as completed?',
            confirmLabel: 'Mark Completed',
        });
        if (!ok) return;
        setActionLoading(id);
        try {
            await eventsAPI.complete(id);
            loadEvents();
        } catch (err) {
            setError(getErrorMessage(err));
        } finally {
            setActionLoading(null);
        }
    };

    const columns = [
        {
            header: 'Reference',
            render: row => (
                <div>
                    <button
                        onClick={() => setPreview({
                            html: eventTemplate(row),
                            title: row.reference_code,
                        })}
                        className="font-mono text-xs font-medium text-primary-700
                            hover:underline"
                        title="Preview document"
                    >
                        {row.reference_code}
                    </button>
                    {row.public_id && (
                        <div className="font-mono text-[10px] text-gray-400" title="Public ID — searchable">
                            {row.public_id}
                        </div>
                    )}
                </div>
            ),
        },
        {
            header: 'Event',
            render: row => (
                <div>
                    <p className="text-sm font-medium text-gray-900">{row.title}</p>
                    <p className="text-xs text-gray-400">
                        {row.event_type}
                        {row.location && ` • ${row.location}`}
                    </p>
                    {row.source === 'MEETING' && row.meeting_id && (
                        <Link to={`/meetings/${row.meeting_id}`} className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-primary-700 hover:underline">
                            <BuildingOffice2Icon className="h-3.5 w-3.5" />Company meeting — open it
                        </Link>
                    )}
                    {row.source === 'ANNIVERSARY' && (
                        <p className="mt-1 text-xs text-violet-700">Every member is told on the day</p>
                    )}
                    {row.is_online && (
                        row.meeting_link ? (
                            <a href={row.meeting_link} target="_blank" rel="noreferrer"
                                onClick={e => e.stopPropagation()}
                                className="mt-1 inline-flex items-center gap-1 text-xs font-medium
                                    text-primary-700 hover:underline">
                                <VideoCameraIcon className="h-3.5 w-3.5" />
                                {row.meeting_provider === 'GOOGLE_MEET' ? 'Join Google Meet' : 'Join online'}
                            </a>
                        ) : (
                            <span className="mt-1 inline-flex items-center gap-1 text-xs text-gray-400">
                                <VideoCameraIcon className="h-3.5 w-3.5" />
                                Online — no link yet
                            </span>
                        )
                    )}
                </div>
            ),
        },
        {
            header: 'Category',
            render: row => (
                <span className="text-xs text-gray-500">
                    {row.category_trail || row.category_name}
                </span>
            ),
        },
        {
            header: 'Date',
            render: row => (
                <div>
                    {row.repeats && (
                        <p className="text-xs text-violet-700 flex items-center gap-1">
                            <ArrowPathIcon className="h-3.5 w-3.5" />Repeats {REPEAT_LABEL[row.recurrence]}
                        </p>
                    )}
                    <p className="text-sm text-gray-900">
                        {row.repeats && row.next_occurrence ? <>Next: {formatDateTime(row.next_occurrence)}</> : formatDateTime(row.event_date)}
                    </p>
                    {row.repeats && <p className="text-[11px] text-gray-400">First: {formatDate(row.event_date)}</p>}
                    {!row.repeats && row.end_date && (
                        <p className="text-xs text-gray-400">
                            Until {formatDateTime(row.end_date)}
                        </p>
                    )}
                </div>
            ),
        },
        {
            header: 'Days Until',
            render: row => (
                <span className={`text-sm font-medium ${
                    row.days_until_event !== null && row.days_until_event <= 7
                        ? 'text-red-600'
                        : row.days_until_event !== null && row.days_until_event <= 30
                        ? 'text-yellow-600'
                        : 'text-gray-600'
                }`}>
                    {row.days_until_event !== null
                        ? `${row.days_until_event} days`
                        : '—'
                    }
                </span>
            ),
        },
        {
            header: 'Status',
            render: row => <StatusBadge status={row.status} />,
        },
        {
            header: 'Actions',
            render: row => (
                <div className="flex gap-2">
                    {canEdit(row) && (
                        <button
                            onClick={() => openEditModal(row)}
                            className="p-1.5 rounded-lg bg-blue-50 text-blue-600
                                hover:bg-blue-100 transition-colors"
                            title="Edit"
                        >
                            <PencilIcon className="h-4 w-4" />
                        </button>
                    )}
                    {!isSystem(row) && (canRunMeetings || ownTypes.length > 0) && row.event_type === 'Meeting' &&
                     !['CANCELLED', 'COMPLETED'].includes(row.status) && (
                        <button
                            onClick={() => setMaking(row)}
                            disabled={actionLoading === row.id}
                            className="p-1.5 rounded-lg bg-primary-50 text-primary-700 hover:bg-primary-100 transition-colors"
                            title="Make it a meeting of the company"
                        >
                            <BuildingOffice2Icon className="h-4 w-4" />
                        </button>
                    )}
                    {!isSystem(row) && ['DRAFT','PENDING_APPROVAL'].includes(row.status) &&
                     hasPermission('EVENT_APPROVE') && (
                        <button
                            onClick={() => handleApprove(row.id)}
                            disabled={actionLoading === row.id}
                            className="p-1.5 rounded-lg bg-green-50 text-green-600
                                hover:bg-green-100 transition-colors"
                            title="Approve & Send Notifications"
                        >
                            <CheckIcon className="h-4 w-4" />
                        </button>
                    )}
                    {!isSystem(row) && row.status === 'APPROVED' && hasPermission('EVENT_MANAGE') && (
                        <button
                            onClick={() => setExtendingRecord(row)}
                            disabled={actionLoading === row.id}
                            className="p-1.5 rounded-lg bg-yellow-50 text-yellow-600
                                hover:bg-yellow-100 transition-colors"
                            title="Extend Event"
                        >
                            <ClockIcon className="h-4 w-4" />
                        </button>
                    )}
                    {!isSystem(row) && row.status === 'APPROVED' && hasPermission('EVENT_MANAGE') && (
                        <button
                            onClick={() => handleComplete(row.id)}
                            disabled={actionLoading === row.id}
                            className="p-1.5 rounded-lg bg-purple-50 text-purple-600
                                hover:bg-purple-100 transition-colors"
                            title="Mark as Completed"
                        >
                            <FlagIcon className="h-4 w-4" />
                        </button>
                    )}
                    {!isSystem(row) && !['CANCELLED','COMPLETED'].includes(row.status) &&
                     hasPermission('EVENT_MANAGE') && (
                        <button
                            onClick={() => handleCancel(row.id)}
                            disabled={actionLoading === row.id}
                            className="p-1.5 rounded-lg bg-red-50 text-red-600
                                hover:bg-red-100 transition-colors"
                            title="Cancel Event"
                        >
                            <XMarkIcon className="h-4 w-4" />
                        </button>
                    )}
                    <button
                        onClick={() => printDocument(eventTemplate(row), row.reference_code)}
                        className="p-1.5 rounded-lg bg-gray-50 text-gray-500
                            hover:bg-gray-100 transition-colors"
                        title="Export this event notice"
                    >
                        <ArrowDownTrayIcon className="h-4 w-4" />
                    </button>
                </div>
            ),
        },
    ];

    return (
        <div>
            <PageHeader
                title="Events"
                subtitle="Company calendar — meetings, deadlines and anniversaries"
                actions={
                    <div className="flex items-center gap-2">
                        {/* v1.94.0 — calendar (default) or list */}
                        <div className="inline-flex rounded-lg border border-gray-200 overflow-hidden" data-tour="events-view">
                            <button onClick={() => setView('calendar')}
                                className={`px-3 py-1.5 text-sm flex items-center gap-1 ${view === 'calendar' ? 'bg-primary-700 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}>
                                <CalendarDaysIcon className="h-4 w-4" />Calendar
                            </button>
                            <button onClick={() => setView('list')}
                                className={`px-3 py-1.5 text-sm flex items-center gap-1 ${view === 'list' ? 'bg-primary-700 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}>
                                <ListBulletIcon className="h-4 w-4" />List
                            </button>
                        </div>
                        {hasPermission('EVENT_CREATE') && (
                            <button
                                onClick={() => { setEditingRecord(null); setShowCreate(true); }}
                                className="btn-primary flex items-center gap-2"
                            >
                                <PlusIcon className="h-4 w-4" />
                                New Event
                            </button>
                        )}
                    </div>
                }
            />

            {notice && (
                <div className="mb-4 rounded-lg bg-green-50 border border-green-200 px-4 py-2 text-sm text-green-800 flex justify-between gap-3">
                    <span>{notice}</span><button className="text-green-700" onClick={() => setNotice(null)}>×</button>
                </div>
            )}

            {error && (
                <div className="mb-4">
                    <ErrorMessage message={error} onDismiss={() => setError(null)} />
                </div>
            )}

            {view === 'calendar' && <EventsCalendar reloadKey={reloadKey} />}

            {view === 'list' && <>
            {/* Status Filter */}
            <div className="card mb-6">
                <div className="flex gap-2 flex-wrap">
                    {['', 'DRAFT', 'APPROVED', 'CANCELLED', 'COMPLETED'].map(s => (
                        <button
                            key={s}
                            onClick={() => { setStatusFilter(s); setPage(1); }}
                            className={`chip-filter ${statusFilter === s ? 'chip-filter-active' : ''}`}
                        >
                            {s || 'All'}
                        </button>
                    ))}
                </div>
            </div>

            <DataTable
                columns={columns}
                data={events}
                loading={loading}
                emptyMessage="No events found"
                searchable
                searchPlaceholder="Search events..."
                pagination={pagination}
                onPageChange={setPage}
            />
            <p className="text-xs text-gray-400 mt-2">A repeating event is listed once, with its next date; the calendar shows every date.</p>
            </>}

            <CreateEventModal
                isOpen={showCreate}
                onClose={closeModal}
                onSuccess={(msg) => { loadEvents(); setReloadKey(k => k + 1); if (typeof msg === 'string') setNotice(msg); }}
                canRunMeetings={canRunMeetings}
                categories={categories}
                eventTypes={eventTypes}
                editingRecord={editingRecord}
                roles={roles}
                allUsers={allUsers}
                googleStatus={googleStatus}
            />

            <ExtendEventModal
                isOpen={!!extendingRecord}
                onClose={() => setExtendingRecord(null)}
                onSuccess={loadEvents}
                event={extendingRecord}
            />

            {/* v1.101.0 — which kind of meeting an event becomes */}
            <Modal isOpen={!!making} onClose={() => setMaking(null)} title="Make it a meeting" subtitle={making ? `"${making.title}" keeps its place in the calendar and follows the meeting from then on.` : null}>
                <div className="flex flex-wrap gap-2">
                    {ownTypes.map(t => <button key={t.id} type="button" className="pill" onClick={() => handleMakeMeeting(making, String(t.id))}>{t.name}</button>)}
                    {canRunMeetings && [['BOARD', 'Board meeting'], ['EGM', 'EGM'], ['AGM', 'AGM']].map(([k, l]) => <button key={k} type="button" className="pill" onClick={() => handleMakeMeeting(making, k)}>{l}</button>)}
                </div>
                <div className="flex justify-end mt-5"><button type="button" className="btn-secondary" onClick={() => setMaking(null)}>Cancel</button></div>
            </Modal>
            <DocumentPreviewModal preview={preview} onClose={() => setPreview(null)} />
        </div>
    );
};

export default EventsPage;