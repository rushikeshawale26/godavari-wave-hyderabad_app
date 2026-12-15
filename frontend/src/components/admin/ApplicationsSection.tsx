import { useEffect, useState, type FormEvent } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import {
  CalendarClock,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileDown,
  LoaderCircle,
  Mail,
  Phone,
  RefreshCw,
  Search,
  Trash2,
  User,
  X,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { ADMIN_INPUT_BASE, ADMIN_SURFACE_INPUT } from './adminInputStyles'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import {
  APPLICATION_STATUS_BADGES,
  cancelAdminApplicationInterview,
  deleteAdminApplication,
  downloadAdminApplicationResume,
  exportAdminApplicationsCsv,
  getAdminApplications,
  getApplicationEmailStatus,
  getAdminErrorMessage,
  isAdminUnauthorizedError,
  retryAdminApplicationEmail,
  triggerBlobDownload,
  updateAdminApplication,
  verifyAdminCareerEmail,
  type AdminEmailDeliveryResult,
  type AdminJobApplication,
  type ApplicationStatus,
} from '../../services/adminApi'

function ResumeLink({ url }: { url: string }) {
  let link: URL
  try {
    link = new URL(url)
  } catch {
    return <span className="text-rose-500">Invalid link</span>
  }
  if (!['http:', 'https:'].includes(link.protocol)) {
    return <span className="text-rose-500">Unsafe link blocked</span>
  }
  if (/(^|\.)example\.(com|org|net)\.?$/.test(link.hostname)) {
    return (
      <span className="text-amber-700 dark:text-amber-300">
        Placeholder link — résumé unavailable
      </span>
    )
  }
  return (
    <a
      href={link.href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline dark:text-sky-300"
    >
      Open Link <ExternalLink size={12} />
    </a>
  )
}

interface ApplicationsSectionProps {
  onUnauthorized: () => void
  onChanged: () => void
  refreshNonce: number
}

const APP_STATUS_OPTIONS: { value: ApplicationStatus; label: string }[] = [
  { value: 'new', label: 'New Application' },
  { value: 'under_review', label: 'Under Review' },
  { value: 'shortlisted', label: 'Shortlisted' },
  { value: 'interview_scheduled', label: 'Interview Scheduled' },
  { value: 'selected', label: 'Selected' },
  { value: 'rejected', label: 'Rejected' },
]

const EMPTY_INTERVIEW = {
  date: '',
  time: '',
  timeZone: 'Asia/Kolkata',
  mode: 'online' as 'online' | 'offline' | 'telephonic',
  location: '',
  interviewerName: '',
  message: '',
}

const isInterviewInFuture = (date: string, time: string, timeZone: string) => {
  const [year, month, day] = date.split('-').map(Number)
  const [hour, minute] = time.split(':').map(Number)
  const wallTime = Date.UTC(year, month - 1, day, hour, minute)
  let timestamp = wallTime
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = Object.fromEntries(
      formatter
        .formatToParts(new Date(timestamp))
        .map((part) => [part.type, part.value]),
    )
    const representedTime = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
    )
    timestamp = wallTime - (representedTime - timestamp)
  }
  return timestamp > Date.now()
}

export default function ApplicationsSection({
  onUnauthorized,
  onChanged,
  refreshNonce,
}: ApplicationsSectionProps) {
  const reducedMotion = useReducedMotion()
  const [query, setQuery] = useState('')
  const debouncedQuery = useDebouncedValue(query, 300)
  const [statusFilter, setStatusFilter] = useState('all')
  const [positionFilter, setPositionFilter] = useState('all')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [sortOrder, setSortOrder] = useState<'latest' | 'oldest'>('latest')
  const [page, setPage] = useState(1)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [applications, setApplications] = useState<AdminJobApplication[]>([])
  const [positions, setPositions] = useState<string[]>([])
  const [summary, setSummary] = useState({
    total: 0,
    new: 0,
    under_review: 0,
    shortlisted: 0,
    interview_scheduled: 0,
    selected: 0,
    rejected: 0,
  })
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(1)

  const [selectedApp, setSelectedApp] = useState<AdminJobApplication | null>(
    null,
  )
  const [resumePreview, setResumePreview] = useState<{
    app: AdminJobApplication
    url: string
  } | null>(null)
  const [schedulingApp, setSchedulingApp] =
    useState<AdminJobApplication | null>(null)
  const [interviewDraft, setInterviewDraft] = useState(EMPTY_INTERVIEW)
  const [previewEmail, setPreviewEmail] = useState(false)
  const [scheduleConfirmation, setScheduleConfirmation] = useState(false)
  const [savingSchedule, setSavingSchedule] = useState(false)
  const [pendingStatusChange, setPendingStatusChange] = useState<{
    app: AdminJobApplication
    status: ApplicationStatus
  } | null>(null)
  const [savingStatus, setSavingStatus] = useState(false)
  const [confirmCancelInterview, setConfirmCancelInterview] = useState(false)
  const [cancellingInterview, setCancellingInterview] = useState(false)
  const [retryingEmailId, setRetryingEmailId] = useState<string | null>(null)
  const [verifyingEmail, setVerifyingEmail] = useState(false)
  const [noteDraft, setNoteDraft] = useState('')
  const [savingDetail, setSavingDetail] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    let active = true
    const timer = window.setTimeout(() => {
      setLoading(true)
      setError(null)
      void getAdminApplications({
        q: debouncedQuery,
        status: statusFilter,
        position: positionFilter,
        dateFrom,
        dateTo,
        sort: sortOrder,
        page,
      })
        .then((data) => {
          if (!active) return
          setApplications(data.applications)
          setSelectedApp((current) =>
            current
              ? data.applications.find((application) => application._id === current._id) ||
                current
              : null,
          )
          setTotal(data.total)
          setTotalPages(data.totalPages)
          setPositions(data.positions)
          setSummary(data.summary)
        })
        .catch((err) => {
          if (!active) return
          if (isAdminUnauthorizedError(err)) {
            onUnauthorized()
            return
          }
          setError(getAdminErrorMessage(err))
        })
        .finally(() => {
          if (active) setLoading(false)
        })
    }, 0)

    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [
    dateFrom,
    dateTo,
    onUnauthorized,
    page,
    positionFilter,
    debouncedQuery,
    refreshNonce,
    sortOrder,
    statusFilter,
  ])

  useEffect(() => {
    const url = resumePreview?.url
    return () => {
      if (url) window.URL.revokeObjectURL(url)
    }
  }, [resumePreview?.url])

  const [pendingEmails, setPendingEmails] = useState<Record<string, string>>({})

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const timers = new Set<number>()
    const check = async (id: string, notificationId: string, attempt: number) => {
      try {
        const status = await getApplicationEmailStatus(id, notificationId, signal)
        if (signal.aborted) return
        if (status === 'pending' && attempt < 8) {
          timers.add(window.setTimeout(() => void check(id, notificationId, attempt + 1), 5000))
          return
        }
        if (status === 'sent') toast.success('The email provider accepted the candidate notification.')
        else if (status === 'failed') toast.error('Email failed. Open the application to retry the email.')
        else toast('Email still pending. Check the application for updates.')
      } catch (err) {
        if (signal.aborted) return
        if (isAdminUnauthorizedError(err)) onUnauthorized()
        else toast('Status saved. Check the application for email delivery updates.')
      }
      setPendingEmails(previous => {
        const remaining = { ...previous }
        delete remaining[notificationId]
        return remaining
      })
      onChanged()
    }
    for (const [notificationId, id] of Object.entries(pendingEmails)) {
      timers.add(window.setTimeout(() => void check(id, notificationId, 0), 2000))
    }
    return () => {
      controller.abort()
      timers.forEach(timer => window.clearTimeout(timer))
    }
  }, [pendingEmails, onChanged, onUnauthorized])

  const showEmailDeliveryResult = (
    application: AdminJobApplication,
    result: AdminEmailDeliveryResult | undefined,
    retry: (notificationId: string) => void,
    notificationId?: string,
  ) => {
    const notifications = application.emailNotifications || []
    const notification = notificationId
      ? notifications.find((notification) => notification._id === notificationId)
      : notifications[notifications.length - 1]
    const deliveryStatus = result?.status || notification?.status
    if (deliveryStatus === 'failed') {
      toast.custom(
        (toastItem) => (
          <div className="flex max-w-md items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 shadow-lg dark:border-amber-400/30 dark:bg-[#302716] dark:text-amber-100">
            <div className="min-w-0 flex-1">
              <p className="font-bold">Application updated; email delivery failed.</p>
              <p className="mt-0.5 break-words">
                {result?.warning ||
                  notification?.error ||
                  'Check the email configuration, then retry.'}
              </p>
            </div>
            <button
              type="button"
              disabled={
                !notification ||
                retryingEmailId === notification._id
              }
              onClick={() => {
                toast.dismiss(toastItem.id)
                if (notification) retry(notification._id)
              }}
              className="shrink-0 rounded-lg bg-amber-700 px-3 py-2 font-bold !text-white disabled:opacity-60"
            >
              Retry Email
            </button>
          </div>
        ),
        { duration: 12000 },
      )
      return
    }
    if (deliveryStatus === 'pending') {
      const id = result?.notificationId || notification?._id
      if (id) setPendingEmails(previous => ({ ...previous, [id]: application._id }))
      toast('Application saved. Candidate email pending.')
      return
    }
    if (result?.status === 'sent' && result.providerAccepted) {
      toast.success('Email sent successfully (accepted by the provider).')
      return
    }
    toast(
      'Application updated, but email acceptance was not confirmed. Check the notification record.',
    )
  }

  const openInspector = (app: AdminJobApplication) => {
    setSelectedApp(app)
    setNoteDraft('')
    setConfirmDelete(false)
  }

  const openInterviewScheduler = (app: AdminJobApplication) => {
    setSchedulingApp(app)
    setInterviewDraft({
      date: app.interview?.date || app.interviewDate?.slice(0, 10) || '',
      time: app.interview?.time || '',
      timeZone: app.interview?.timeZone || 'Asia/Kolkata',
      mode: app.interview?.mode || 'online',
      location: app.interview?.location || '',
      interviewerName: app.interview?.interviewerName || '',
      message: app.interview?.message || '',
    })
    setPreviewEmail(false)
    setScheduleConfirmation(false)
  }

  const handleStatusChange = async (
    app: AdminJobApplication,
    nextStatus: ApplicationStatus,
  ) => {
    if (app.status === nextStatus) return
    if (nextStatus === 'interview_scheduled') {
      openInterviewScheduler(app)
      return
    }
    setPendingStatusChange({ app, status: nextStatus })
  }

  const confirmStatusChange = async () => {
    if (!pendingStatusChange || savingStatus) return
    const { app, status } = pendingStatusChange
    setSavingStatus(true)
    try {
      const result = await updateAdminApplication(app._id, {
        status,
      })
      const updated = result.application
      setApplications((prev) =>
        prev.map((application) =>
          application._id === app._id ? updated : application,
        ),
      )
      if (selectedApp?._id === app._id) setSelectedApp(updated)
      setPendingStatusChange(null)
      onChanged()
      if (['shortlisted', 'selected', 'rejected'].includes(status)) {
        showEmailDeliveryResult(
          updated,
          result.emailDelivery,
          (notificationId) => void handleRetryEmail(updated, notificationId),
        )
      } else {
        toast.success('Application status updated.')
      }
    } catch (err) {
      if (isAdminUnauthorizedError(err)) {
        onUnauthorized()
        return
      }
      toast.error(getAdminErrorMessage(err))
      onChanged()
    } finally {
      setSavingStatus(false)
    }
  }

  const handleScheduleInterview = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!schedulingApp || savingSchedule) return
    try {
      if (
        !isInterviewInFuture(
          interviewDraft.date,
          interviewDraft.time,
          interviewDraft.timeZone,
        )
      ) {
        toast.error('Choose an interview date and time in the future.')
        return
      }
    } catch {
      toast.error('Enter a valid time zone, such as Asia/Kolkata.')
      return
    }
    setScheduleConfirmation(true)
  }

  const confirmScheduleInterview = async () => {
    if (!schedulingApp || savingSchedule) return
    setSavingSchedule(true)
    try {
      const result = await updateAdminApplication(schedulingApp._id, {
        status: 'interview_scheduled',
        interview: interviewDraft,
      })
      const updated = result.application
      setApplications((prev) =>
        prev.map((application) =>
          application._id === updated._id ? updated : application,
        ),
      )
      if (selectedApp?._id === updated._id) setSelectedApp(updated)
      setSchedulingApp(null)
      setScheduleConfirmation(false)
      onChanged()
      showEmailDeliveryResult(
        updated,
        result.emailDelivery,
        (notificationId) => void handleRetryEmail(updated, notificationId),
      )
    } catch (err) {
      if (isAdminUnauthorizedError(err)) {
        onUnauthorized()
        return
      }
      toast.error(getAdminErrorMessage(err))
      onChanged()
    } finally {
      setSavingSchedule(false)
    }
  }

  const handleCancelInterview = async () => {
    if (!selectedApp || cancellingInterview) return
    setCancellingInterview(true)
    try {
      const result = await cancelAdminApplicationInterview(selectedApp._id)
      const updated = result.application
      setSelectedApp(updated)
      setApplications((prev) =>
        prev.map((application) =>
          application._id === updated._id ? updated : application,
        ),
      )
      setConfirmCancelInterview(false)
      onChanged()
      showEmailDeliveryResult(
        updated,
        result.emailDelivery,
        (notificationId) => void handleRetryEmail(updated, notificationId),
      )
    } catch (err) {
      if (isAdminUnauthorizedError(err)) {
        onUnauthorized()
        return
      }
      toast.error(getAdminErrorMessage(err))
      onChanged()
    } finally {
      setCancellingInterview(false)
    }
  }

  const handleRetryEmail = async (
    app: AdminJobApplication,
    notificationId: string,
  ) => {
    if (retryingEmailId) return
    setRetryingEmailId(notificationId)
    try {
      const result = await retryAdminApplicationEmail(app._id, notificationId)
      const updated = result.application
      setSelectedApp((current) =>
        current?._id === updated._id ? updated : current,
      )
      setApplications((prev) =>
        prev.map((application) =>
          application._id === updated._id ? updated : application,
        ),
      )
      onChanged()
      showEmailDeliveryResult(
        updated,
        result.emailDelivery,
        (nextNotificationId) => void handleRetryEmail(updated, nextNotificationId),
        notificationId,
      )
    } catch (err) {
      if (isAdminUnauthorizedError(err)) {
        onUnauthorized()
        return
      }
      toast.error(getAdminErrorMessage(err))
      onChanged()
    } finally {
      setRetryingEmailId(null)
    }
  }

  const handleSaveDetails = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!selectedApp || savingDetail) return

    setSavingDetail(true)
    try {
      const result = await updateAdminApplication(selectedApp._id, {
        ...(noteDraft.trim() ? { note: noteDraft.trim() } : {}),
      })
      const updated = result.application
      setSelectedApp(updated)
      setNoteDraft('')
      setApplications((prev) =>
        prev.map((a) => (a._id === updated._id ? updated : a)),
      )
      onChanged()
      toast.success('Application details saved.')
    } catch (err) {
      if (isAdminUnauthorizedError(err)) {
        onUnauthorized()
        return
      }
      toast.error(getAdminErrorMessage(err))
    } finally {
      setSavingDetail(false)
    }
  }

  const handleDownloadResume = async (app: AdminJobApplication) => {
    try {
      const blob = await downloadAdminApplicationResume(app._id)
      triggerBlobDownload(blob, app.resumeFileName || `resume-${app.fullName}`)
    } catch (err) {
      if (isAdminUnauthorizedError(err)) {
        onUnauthorized()
        return
      }
      toast.error(getAdminErrorMessage(err))
    }
  }

  const handlePreviewResume = async (app: AdminJobApplication) => {
    try {
      const blob = await downloadAdminApplicationResume(app._id)
      setResumePreview({
        app,
        url: window.URL.createObjectURL(blob),
      })
    } catch (err) {
      if (isAdminUnauthorizedError(err)) {
        onUnauthorized()
        return
      }
      toast.error(getAdminErrorMessage(err))
    }
  }

  const handleExportCsv = async () => {
    try {
      const blob = await exportAdminApplicationsCsv({
        q: query,
        status: statusFilter,
        position: positionFilter,
        dateFrom,
        dateTo,
      })
      triggerBlobDownload(
        blob,
        `godavari-wave-applications-${new Date().toISOString().slice(0, 10)}.csv`,
      )
      toast.success('Applications exported to CSV.')
    } catch (err) {
      if (isAdminUnauthorizedError(err)) {
        onUnauthorized()
        return
      }
      toast.error(getAdminErrorMessage(err))
    }
  }

  const handleVerifyEmail = async () => {
    if (verifyingEmail) return
    setVerifyingEmail(true)
    try {
      const result = await verifyAdminCareerEmail()
      if (!result.verified) {
        toast(result.message || 'Email setup could not be fully verified.')
        return
      }
      const sourceInfo = result.configSources
        ? ` Sources: ${Object.entries(result.configSources)
            .map(([key, source]) => `${key}=${source}`)
            .join(', ')}.`
        : ''
      toast.success(
        result.provider === 'smtp'
          ? `SMTP authentication succeeded on the ${result.runtime || 'active'} backend (${result.host}:${result.port}${result.starttls ? ', STARTTLS' : ''}).${sourceInfo}`
          : `Resend sender configuration verified on the ${result.runtime || 'active'} backend.`,
      )
    } catch (err) {
      if (isAdminUnauthorizedError(err)) {
        onUnauthorized()
        return
      }
      toast.error(getAdminErrorMessage(err))
    } finally {
      setVerifyingEmail(false)
    }
  }

  const handleDeleteApp = async () => {
    if (!selectedApp) return
    try {
      await deleteAdminApplication(selectedApp._id)
      setSelectedApp(null)
      onChanged()
      toast.success('Application removed.')
    } catch (err) {
      if (isAdminUnauthorizedError(err)) {
        onUnauthorized()
        return
      }
      toast.error(getAdminErrorMessage(err))
    }
  }

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-white/10 dark:bg-[#0d1c36]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[220px] flex-1">
            <Search
              size={15}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setPage(1)
              }}
              placeholder="Search applicant name, email, phone, position, or qualification..."
              className={`w-full rounded-xl py-2 pl-9 pr-3 text-xs font-medium ${ADMIN_INPUT_BASE}`}
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleVerifyEmail()}
              disabled={verifyingEmail}
              className="inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-white px-3 py-2 text-xs font-bold text-blue-800 shadow-xs transition hover:bg-blue-50 disabled:opacity-60 dark:border-blue-400/30 dark:bg-white/5 dark:text-white dark:hover:bg-white/10"
            >
              {verifyingEmail ? (
                <LoaderCircle size={14} className="animate-spin" />
              ) : (
                <Mail size={14} />
              )}
              {verifyingEmail ? 'Verifying...' : 'Verify Email Setup'}
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={total === 0}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#164e8a] to-[#2563eb] px-4 py-2 text-xs font-bold !text-white shadow-xs transition hover:brightness-110 disabled:opacity-50"
            >
              <Download size={14} />
              Export Applications CSV
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1 block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Status
            </label>
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value)
                setPage(1)
              }}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${ADMIN_INPUT_BASE}`}
            >
              <option value="all">All Statuses</option>
              {APP_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Position
            </label>
            <select
              value={positionFilter}
              onChange={(e) => {
                setPositionFilter(e.target.value)
                setPage(1)
              }}
              className={`max-w-[200px] rounded-xl px-3 py-1.5 text-xs font-semibold ${ADMIN_INPUT_BASE}`}
            >
              <option value="all">All Positions</option>
              {positions.map((pos) => (
                <option key={pos} value={pos}>
                  {pos}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              From
            </label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value)
                setPage(1)
              }}
              className={`rounded-xl px-2.5 py-1.5 text-xs font-medium ${ADMIN_INPUT_BASE}`}
            />
          </div>

          <div>
            <label className="mb-1 block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              To
            </label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value)
                setPage(1)
              }}
              className={`rounded-xl px-2.5 py-1.5 text-xs font-medium ${ADMIN_INPUT_BASE}`}
            />
          </div>

          <div>
            <label className="mb-1 block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Sort
            </label>
            <select
              value={sortOrder}
              onChange={(e) =>
                setSortOrder(e.target.value as 'latest' | 'oldest')
              }
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${ADMIN_INPUT_BASE}`}
            >
              <option value="latest">Latest First</option>
              <option value="oldest">Oldest First</option>
            </select>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-7">
        {[
          { label: 'Total Applications', count: summary.total, tone: 'text-slate-700 dark:text-white' },
          { label: 'New Applications', count: summary.new, tone: 'text-blue-700 dark:text-sky-300' },
          { label: 'Under Review', count: summary.under_review, tone: 'text-sky-700 dark:text-sky-300' },
          { label: 'Shortlisted', count: summary.shortlisted, tone: 'text-indigo-700 dark:text-indigo-300' },
          { label: 'Scheduled Interviews', count: summary.interview_scheduled, tone: 'text-amber-700 dark:text-amber-300' },
          { label: 'Selected', count: summary.selected, tone: 'text-emerald-700 dark:text-emerald-300' },
          { label: 'Rejected', count: summary.rejected, tone: 'text-rose-700 dark:text-rose-300' },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-xs dark:border-white/10 dark:bg-[#0d1c36]"
          >
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {card.label}
            </p>
            <p className={`mt-1 text-xl font-extrabold ${card.tone}`}>
              {loading ? '—' : card.count}
            </p>
          </div>
        ))}
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800 dark:border-rose-400/35 dark:bg-rose-500/15 dark:text-rose-200">
          {error}
        </div>
      )}

      {/* Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs dark:border-white/10 dark:bg-[#0d1c36]">
        <div className="border-b border-slate-100 px-5 py-3.5 text-xs font-bold text-slate-800 dark:border-white/10 dark:text-white">
          Submitted Job Applications ({total})
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-14 text-sm text-slate-500">
            <LoaderCircle size={20} className="mr-2 animate-spin text-blue-600" />
            Loading applications...
          </div>
        ) : applications.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <User size={30} className="mx-auto text-slate-300 dark:text-slate-600" />
            <p className="mt-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
              No job applications found
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Applications submitted from the Careers page are stored in MongoDB and listed here.
            </p>
          </div>
        ) : (
          <div className="admin-animate-fade overflow-x-auto">
            <table className="w-full min-w-[880px] text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:bg-white/5 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">Applicant</th>
                  <th className="px-4 py-3">Position &amp; Qualification</th>
                  <th className="px-4 py-3">Resume</th>
                  <th className="px-4 py-3">Applied</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                {applications.map((app) => (
                  <tr
                    key={app._id}
                    className="transition-colors duration-150 hover:bg-blue-50/40 dark:hover:bg-white/[0.06]"
                  >
                    <td className="px-4 py-3.5 align-top">
                      <p className="font-bold text-slate-900 dark:text-white">
                        {app.fullName}
                      </p>
                      <p className="text-[11px] text-blue-700 dark:text-sky-300">
                        {app.email}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {app.phone}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 align-top">
                      <p className="font-bold text-slate-900 dark:text-white">
                        {app.position}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Exp: {app.experience || 'Fresher'}
                        {app.education ? ` · ${app.education}` : ''}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 align-top">
                      {app.hasResumeFile ? (
                        <div className="flex flex-wrap gap-1.5">
                          {app.resumeFileName.toLowerCase().endsWith('.pdf') && (
                            <button
                              type="button"
                              onClick={() => void handlePreviewResume(app)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:text-slate-200"
                            >
                              <Eye size={12} />
                              Preview
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDownloadResume(app)}
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-700 bg-blue-600 px-2.5 py-1 text-[11px] font-bold !text-white hover:bg-blue-700 dark:border-blue-500 dark:bg-blue-600 dark:!text-white"
                          >
                            <FileDown size={13} />
                            Download
                          </button>
                        </div>
                      ) : app.resumeUrl ? (
                        <ResumeLink url={app.resumeUrl} />
                      ) : (
                        <span className="text-slate-400">Not attached</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 align-top text-[11px] text-slate-500 dark:text-slate-400">
                      {new Date(app.createdAt).toLocaleString(undefined, {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </td>
                    <td className="px-4 py-3.5 align-top">
                      <select
                        value={app.status}
                        onChange={(e) =>
                          handleStatusChange(
                            app,
                            e.target.value as ApplicationStatus,
                          )
                        }
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-bold focus:outline-none ${APPLICATION_STATUS_BADGES[app.status]}`}
                      >
                        {APP_STATUS_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-3.5 text-right align-top">
                      <button
                        type="button"
                        onClick={() => openInspector(app)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100 dark:border-white/15 dark:bg-white/10 dark:text-white"
                      >
                        <Eye size={13} />
                        View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3 text-xs dark:border-white/10">
            <span className="text-slate-500">
              Page {page} of {totalPages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-slate-200 px-3 py-1 font-semibold disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded-lg border border-slate-200 px-3 py-1 font-semibold disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Applicant Details Modal */}
      <AnimatePresence>
        {selectedApp && (
          <motion.div
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reducedMotion ? 0 : 0.18, ease: 'easeOut' }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
            role="dialog"
            aria-modal="true"
            onClick={(e) => {
              if (e.target === e.currentTarget) setSelectedApp(null)
            }}
          >
            <motion.div
              initial={
                reducedMotion ? false : { opacity: 0, scale: 0.96, y: 12 }
              }
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={
                reducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, scale: 0.96, y: 8 }
              }
              transition={{
                duration: reducedMotion ? 0 : 0.22,
                ease: [0.16, 1, 0.3, 1],
              }}
              className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-white/15 dark:bg-[#0d1c36]"
            >
            <div className="flex items-center justify-between bg-gradient-to-r from-[#0b1f3a] to-[#164e8a] px-6 py-4 text-white">
              <div>
                <h3 className="text-base font-bold text-white">
                  {selectedApp.fullName}
                </h3>
                <p className="text-xs text-sky-200">
                  Applied for {selectedApp.position}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedApp(null)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
                aria-label="Close applicant details"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto p-6 text-xs">
              <div className="grid gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:grid-cols-2 dark:border-white/10 dark:bg-white/5">
                <p className="flex items-center gap-2 font-semibold">
                  <Mail size={14} className="text-blue-600" />
                  <a href={`mailto:${selectedApp.email}`} className="hover:underline">
                    {selectedApp.email}
                  </a>
                </p>
                <p className="flex items-center gap-2 font-semibold">
                  <Phone size={14} className="text-blue-600" />
                  <a href={`tel:${selectedApp.phone}`} className="hover:underline">
                    {selectedApp.phone}
                  </a>
                </p>
                <p>
                  <strong>Experience:</strong> {selectedApp.experience || 'Fresher'}
                </p>
                <p>
                  <strong>Education:</strong> {selectedApp.education || '—'}
                </p>
                {selectedApp.address && (
                  <p className="sm:col-span-2">
                    <strong>Address:</strong> {selectedApp.address}
                  </p>
                )}
              </div>

              {selectedApp.coverLetter && (
                <div className="rounded-2xl border border-slate-200/80 p-4 dark:border-white/10">
                  <p className="mb-1 font-bold uppercase tracking-wider text-slate-400">
                    Cover Note
                  </p>
                  <p className="whitespace-pre-wrap leading-relaxed text-slate-700 dark:text-slate-200">
                    {selectedApp.coverLetter}
                  </p>
                </div>
              )}

              <form
                onSubmit={handleSaveDetails}
                className="space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-white/10 dark:bg-white/5"
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block font-bold">Status</label>
                    <select
                      value={selectedApp.status}
                      onChange={(e) =>
                        handleStatusChange(
                          selectedApp,
                          e.target.value as ApplicationStatus,
                        )
                      }
                      className={`w-full rounded-xl px-3 py-2 font-semibold ${ADMIN_SURFACE_INPUT}`}
                    >
                      {APP_STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-col justify-end">
                    <span className="mb-1 flex items-center gap-1 font-bold">
                      <CalendarClock size={13} /> Interview Date
                    </span>
                    <div className="flex min-h-10 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-white/15 dark:bg-[#102342]">
                      <span>
                        {selectedApp.interviewDate
                          ? `${new Date(selectedApp.interviewDate).toLocaleDateString()}${selectedApp.interview?.time ? ` · ${selectedApp.interview.time} ${selectedApp.interview.timeZone || 'Asia/Kolkata'}` : ''}`
                          : 'Not scheduled'}
                      </span>
                      <button
                        type="button"
                        onClick={() => openInterviewScheduler(selectedApp)}
                        className="font-bold text-blue-700 hover:underline dark:text-sky-300"
                      >
                        {selectedApp.interviewDate ? 'Reschedule' : 'Schedule'}
                      </button>
                    </div>
                  </div>
                </div>
                {selectedApp.interviewDate && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] dark:border-amber-400/20 dark:bg-amber-500/10">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      {selectedApp.interview?.mode || 'online'} interview
                      {selectedApp.interview?.location
                        ? ` · ${selectedApp.interview.location}`
                        : ''}
                      {selectedApp.interview?.cancelledAt ? ' · Cancelled' : ''}
                    </span>
                    {selectedApp.status === 'interview_scheduled' && (
                      <button
                        type="button"
                        onClick={() => setConfirmCancelInterview(true)}
                        className="font-bold text-rose-700 hover:underline dark:text-rose-300"
                      >
                        Cancel interview
                      </button>
                    )}
                  </div>
                )}

                <div>
                  <label className="mb-1 block font-bold">
                    Add HR Evaluation Note
                  </label>
                  <input
                    type="text"
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    placeholder="Interview feedback or follow-up note..."
                    className={`w-full rounded-xl px-3 py-2 font-medium ${ADMIN_SURFACE_INPUT}`}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={savingDetail}
                    className="rounded-xl bg-blue-600 px-4 py-2 font-bold !text-white hover:bg-blue-700 disabled:opacity-60"
                  >
                    {savingDetail ? 'Saving...' : 'Save Application Update'}
                  </button>

                  {!confirmDelete ? (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="inline-flex items-center gap-1 rounded-xl border border-rose-700 bg-rose-600 px-3 py-2 font-bold !text-white hover:bg-rose-700 dark:border-rose-500 dark:bg-rose-600 dark:!text-white"
                    >
                      <Trash2 size={13} />
                      Delete
                    </button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="rounded-lg border px-3 py-1.5 font-semibold"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleDeleteApp}
                        className="rounded-lg bg-rose-600 px-3 py-1.5 font-bold !text-white"
                      >
                        Confirm Delete
                      </button>
                    </div>
                  )}
                </div>
              </form>

              {selectedApp.notes && selectedApp.notes.length > 0 && (
                <div className="space-y-2">
                  <p className="font-bold uppercase tracking-wider text-slate-400">
                    HR Notes
                  </p>
                  {selectedApp.notes.map((n, i) => (
                    <div
                      key={n._id || i}
                      className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 dark:border-white/10 dark:bg-white/5"
                    >
                      <p>{n.text}</p>
                      <p className="mt-0.5 text-[10px] text-slate-400">
                        {n.addedBy} · {new Date(n.createdAt).toLocaleString()}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {selectedApp.emailNotifications &&
                selectedApp.emailNotifications.length > 0 && (
                  <section className="space-y-2">
                    <h4 className="font-bold uppercase tracking-wider text-slate-400">
                      Email delivery
                    </h4>
                    {selectedApp.emailNotifications
                      .slice()
                      .reverse()
                      .map((notification) => (
                        <div
                          key={notification._id}
                          className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200 px-3 py-2.5 dark:border-white/10"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-800 dark:text-slate-100">
                              {notification.subject || notification.type.replaceAll('_', ' ')}
                            </p>
                            <p className="mt-0.5 text-[10px] text-slate-500">
                              {notification.recipient} ·{' '}
                              {new Date(notification.createdAt).toLocaleString()}
                            </p>
                            {notification.status === 'sent' && (
                              <p className="mt-1 text-[10px] text-emerald-700 dark:text-emerald-300">
                                Provider accepted
                                {notification.provider
                                  ? ` via ${notification.provider.toUpperCase()}`
                                  : ''}
                                {notification.providerAcceptedAt
                                  ? ` at ${new Date(notification.providerAcceptedAt).toLocaleString()}`
                                  : ''}
                                . Recipient delivery:{' '}
                                {notification.recipientDeliveryStatus || 'unknown'}.
                              </p>
                            )}
                            {notification.error && (
                              <p className="mt-1 break-words text-[10px] text-rose-700 dark:text-rose-300">
                                {notification.error}
                              </p>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span
                              className={`rounded-full px-2 py-1 text-[10px] font-bold uppercase ${
                                notification.status === 'sent'
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
                                  : notification.status === 'failed'
                                    ? 'bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300'
                                    : 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'
                              }`}
                            >
                              {notification.status}
                            </span>
                            {notification.status === 'failed' && (
                              <button
                                type="button"
                                disabled={retryingEmailId === notification._id}
                                onClick={() =>
                                  void handleRetryEmail(selectedApp, notification._id)
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-blue-700 bg-blue-600 px-2 py-1 text-[10px] font-bold !text-white hover:bg-blue-700 disabled:opacity-50 dark:border-blue-500 dark:bg-blue-600 dark:!text-white"
                              >
                                {retryingEmailId === notification._id ? (
                                  <LoaderCircle size={11} className="animate-spin" />
                                ) : (
                                  <RefreshCw size={11} />
                                )}
                                {retryingEmailId === notification._id
                                  ? 'Retrying...'
                                  : 'Retry Email'}
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                  </section>
                )}

              {selectedApp.activity && selectedApp.activity.length > 0 && (
                <section className="space-y-3">
                  <h4 className="font-bold uppercase tracking-wider text-slate-400">
                    Candidate activity
                  </h4>
                  <ol className="space-y-0">
                    {selectedApp.activity
                      .slice()
                      .sort(
                        (first, second) =>
                          new Date(first.createdAt).getTime() -
                          new Date(second.createdAt).getTime(),
                      )
                      .map((activity, index) => (
                        <li key={activity._id || `${activity.action}-${index}`} className="relative flex gap-3 pb-4 last:pb-0">
                          <span className="relative z-10 mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-700 ring-1 ring-blue-200 dark:bg-blue-500/15 dark:text-sky-300 dark:ring-blue-400/30">
                            {activity.action.includes('email') ? (
                              <Mail size={11} />
                            ) : activity.action.includes('interview') ? (
                              <CalendarClock size={11} />
                            ) : (
                              <CheckCircle2 size={11} />
                            )}
                          </span>
                          {index < (selectedApp.activity?.length || 0) - 1 && (
                            <span className="absolute left-[9px] top-5 h-full w-px bg-slate-200 dark:bg-white/10" />
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold text-slate-800 dark:text-slate-100">
                              {activity.message}
                            </p>
                            <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                              {activity.performedBy} ·{' '}
                              {new Date(activity.createdAt).toLocaleString()}
                            </p>
                          </div>
                        </li>
                      ))}
                  </ol>
                </section>
              )}
            </div>
          </motion.div>
        </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {schedulingApp && (
          <motion.div
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
            role="dialog"
            aria-modal="true"
            aria-labelledby="schedule-interview-title"
            onClick={(event) => {
              if (event.target === event.currentTarget && !savingSchedule) {
                setSchedulingApp(null)
              }
            }}
          >
            <motion.form
              onSubmit={handleScheduleInterview}
              initial={
                reducedMotion ? false : { opacity: 0, scale: 0.96, y: 12 }
              }
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              className="max-h-[92vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-white/15 dark:bg-[#0d1c36]"
            >
              <div>
                <h3
                  id="schedule-interview-title"
                  className="text-base font-bold text-slate-900 dark:text-white"
                >
                  {schedulingApp.status === 'interview_scheduled'
                    ? 'Reschedule interview'
                    : 'Schedule interview'}
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  The invitation will be sent to the candidate’s registered email.
                </p>
              </div>

              <div className="grid gap-3 rounded-xl bg-slate-50 p-3 text-xs sm:grid-cols-3 dark:bg-white/5">
                <p><strong>Candidate:</strong> {schedulingApp.fullName}</p>
                <p className="break-all"><strong>Email:</strong> {schedulingApp.email}</p>
                <p><strong>Position:</strong> {schedulingApp.position}</p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs font-bold">
                  Interview Date
                  <input
                    type="date"
                    required
                    min={new Date().toISOString().slice(0, 10)}
                    value={interviewDraft.date}
                    onChange={(event) =>
                      setInterviewDraft((draft) => ({
                        ...draft,
                        date: event.target.value,
                      }))
                    }
                    className={`mt-1 w-full rounded-xl px-3 py-2 font-medium ${ADMIN_SURFACE_INPUT}`}
                  />
                </label>
                <label className="block text-xs font-bold">
                  Interview Time
                  <input
                    type="time"
                    required
                    value={interviewDraft.time}
                    onChange={(event) =>
                      setInterviewDraft((draft) => ({
                        ...draft,
                        time: event.target.value,
                      }))
                    }
                    className={`mt-1 w-full rounded-xl px-3 py-2 font-medium ${ADMIN_SURFACE_INPUT}`}
                  />
                </label>
                <label className="block text-xs font-bold">
                  Time Zone (IST / Asia/Kolkata)
                  <input
                    type="text"
                    required
                    value={interviewDraft.timeZone}
                    onChange={(event) =>
                      setInterviewDraft((draft) => ({
                        ...draft,
                        timeZone: event.target.value,
                      }))
                    }
                    placeholder="Asia/Kolkata"
                    className={`mt-1 w-full rounded-xl px-3 py-2 font-medium ${ADMIN_SURFACE_INPUT}`}
                  />
                </label>
                <label className="block text-xs font-bold">
                  Interview Mode
                  <select
                    required
                    value={interviewDraft.mode}
                    onChange={(event) =>
                      setInterviewDraft((draft) => ({
                        ...draft,
                        mode: event.target.value as typeof draft.mode,
                      }))
                    }
                    className={`mt-1 w-full rounded-xl px-3 py-2 font-medium ${ADMIN_SURFACE_INPUT}`}
                  >
                    <option value="online">Online</option>
                    <option value="offline">Offline</option>
                    <option value="telephonic">Telephonic</option>
                  </select>
                </label>
                <label className="block text-xs font-bold sm:col-span-2">
                  Interview Location or Meeting Link
                  <input
                    type="text"
                    required
                    maxLength={500}
                    value={interviewDraft.location}
                    onChange={(event) =>
                      setInterviewDraft((draft) => ({
                        ...draft,
                        location: event.target.value,
                      }))
                    }
                    placeholder="Office address, video meeting link, or phone details"
                    className={`mt-1 w-full rounded-xl px-3 py-2 font-medium ${ADMIN_SURFACE_INPUT}`}
                  />
                </label>
                <label className="block text-xs font-bold sm:col-span-2">
                  Interviewer Name <span className="font-normal text-slate-400">(optional)</span>
                  <input
                    type="text"
                    maxLength={120}
                    value={interviewDraft.interviewerName}
                    onChange={(event) =>
                      setInterviewDraft((draft) => ({
                        ...draft,
                        interviewerName: event.target.value,
                      }))
                    }
                    className={`mt-1 w-full rounded-xl px-3 py-2 font-medium ${ADMIN_SURFACE_INPUT}`}
                  />
                </label>
                <label className="block text-xs font-bold sm:col-span-2">
                  Custom Message / Additional Instructions
                  <textarea
                    rows={3}
                    maxLength={2000}
                    value={interviewDraft.message}
                    onChange={(event) =>
                      setInterviewDraft((draft) => ({
                        ...draft,
                        message: event.target.value,
                      }))
                    }
                    className={`mt-1 w-full rounded-xl px-3 py-2 font-medium ${ADMIN_SURFACE_INPUT}`}
                  />
                </label>
              </div>

              {previewEmail && (
                <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 text-xs dark:border-blue-400/20 dark:bg-blue-500/10">
                  <p className="font-bold text-blue-900 dark:text-sky-200">
                    Godavari Wave Technologies · Interview invitation
                  </p>
                  <p className="mt-3">Dear {schedulingApp.fullName},</p>
                  <p className="mt-2">
                    We are pleased to invite you to interview for{' '}
                    <strong>{schedulingApp.position}</strong>.
                  </p>
                  <p className="mt-2">
                    {interviewDraft.date} at {interviewDraft.time}{' '}
                    {interviewDraft.timeZone} · {interviewDraft.mode} ·{' '}
                    {interviewDraft.location || 'Location/link to be provided'}
                  </p>
                  {interviewDraft.interviewerName && (
                    <p className="mt-2">Interviewer: {interviewDraft.interviewerName}</p>
                  )}
                  {interviewDraft.message && (
                    <p className="mt-2 whitespace-pre-wrap">{interviewDraft.message}</p>
                  )}
                  <p className="mt-3">Regards, Human Resources Department</p>
                </div>
              )}

              {scheduleConfirmation && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs dark:border-amber-400/30 dark:bg-amber-500/10">
                  <p className="font-bold text-amber-900 dark:text-amber-200">
                    Confirm interview and send email?
                  </p>
                  <p className="mt-1 text-amber-800 dark:text-amber-100">
                    The candidate’s status will be set to Interview Scheduled.
                  </p>
                </div>
              )}

              <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4 dark:border-white/10">
                <button
                  type="button"
                  disabled={savingSchedule}
                  onClick={() => {
                    if (scheduleConfirmation) setScheduleConfirmation(false)
                    else setSchedulingApp(null)
                  }}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 disabled:opacity-50 dark:border-white/15 dark:text-slate-200"
                >
                  {scheduleConfirmation ? 'Back' : 'Cancel'}
                </button>
                {!scheduleConfirmation && (
                  <>
                    <button
                      type="button"
                      onClick={() => setPreviewEmail((show) => !show)}
                      className="rounded-xl border border-blue-200 px-4 py-2 text-xs font-bold text-blue-700 hover:bg-blue-50 dark:border-blue-400/30 dark:text-sky-300"
                    >
                      {previewEmail ? 'Hide Preview' : 'Preview Email'}
                    </button>
                    <button
                      type="submit"
                      disabled={savingSchedule}
                      className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold !text-white hover:bg-blue-700 disabled:opacity-60"
                    >
                      Schedule &amp; Send Email
                    </button>
                  </>
                )}
                {scheduleConfirmation && (
                  <button
                    type="button"
                    disabled={savingSchedule}
                    onClick={() => void confirmScheduleInterview()}
                    className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold !text-white hover:bg-blue-700 disabled:opacity-60"
                  >
                    {savingSchedule && <LoaderCircle size={14} className="animate-spin" />}
                    {savingSchedule ? 'Sending...' : 'Confirm & Send'}
                  </button>
                )}
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {pendingStatusChange && (
          <motion.div
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-application-status-title"
          >
            <motion.div
              initial={reducedMotion ? false : { opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-white/15 dark:bg-[#0d1c36]"
            >
              <h3 id="confirm-application-status-title" className="text-base font-bold">
                Confirm application status
              </h3>
              <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                Update <strong>{pendingStatusChange.app.fullName}</strong> to{' '}
                <strong>
                  {APP_STATUS_OPTIONS.find(
                    (option) => option.value === pendingStatusChange.status,
                  )?.label}
                </strong>
                ?
                {['shortlisted', 'selected', 'rejected'].includes(
                  pendingStatusChange.status,
                ) && (
                  <>
                    {' '}
                    A notification email will be sent to{' '}
                    <strong>{pendingStatusChange.app.email}</strong>.
                  </>
                )}
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={savingStatus}
                  onClick={() => setPendingStatusChange(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold disabled:opacity-50 dark:border-white/15"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={savingStatus}
                  onClick={() => void confirmStatusChange()}
                  className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold !text-white disabled:opacity-60"
                >
                  {savingStatus && <LoaderCircle size={14} className="animate-spin" />}
                  {savingStatus ? 'Updating...' : 'Confirm & Update'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {confirmCancelInterview && selectedApp && (
          <motion.div
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cancel-interview-title"
          >
            <motion.div
              initial={reducedMotion ? false : { opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-white/15 dark:bg-[#0d1c36]"
            >
              <h3 id="cancel-interview-title" className="text-base font-bold">
                Cancel scheduled interview?
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                This will notify {selectedApp.fullName} at {selectedApp.email} and return the application to Under Review.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={cancellingInterview}
                  onClick={() => setConfirmCancelInterview(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold disabled:opacity-50 dark:border-white/15"
                >
                  Keep Interview
                </button>
                <button
                  type="button"
                  disabled={cancellingInterview}
                  onClick={() => void handleCancelInterview()}
                  className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold !text-white disabled:opacity-50"
                >
                  {cancellingInterview && (
                    <LoaderCircle size={13} className="animate-spin" />
                  )}
                  {cancellingInterview ? 'Cancelling...' : 'Cancel & Notify'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {resumePreview && (
          <motion.div
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/75 p-3 sm:p-6"
            role="dialog"
            aria-modal="true"
            aria-label={`Resume preview for ${resumePreview.app.fullName}`}
          >
            <div className="flex h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-[#0d1c36]">
              <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-white/10">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold">
                    Resume preview · {resumePreview.app.fullName}
                  </p>
                  <p className="truncate text-[11px] text-slate-500">
                    {resumePreview.app.resumeFileName}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleDownloadResume(resumePreview.app)}
                    className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold !text-white"
                  >
                    <Download size={13} />
                    Download
                  </button>
                  <button
                    type="button"
                    onClick={() => setResumePreview(null)}
                    className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-white/10"
                    aria-label="Close resume preview"
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>
              <iframe
                src={resumePreview.url}
                title={`Resume PDF for ${resumePreview.app.fullName}`}
                className="min-h-0 flex-1 bg-slate-100"
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
