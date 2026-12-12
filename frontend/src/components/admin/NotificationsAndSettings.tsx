import { useEffect, useState, type FormEvent } from 'react'
import {
  AlertTriangle,
  Activity,
  Bell,
  Briefcase,
  CalendarClock,
  Clock3,
  Inbox,
  KeyRound,
  LoaderCircle,
  LogIn,
  ShieldAlert,
  ShieldCheck,
  Sun,
  UserPlus,
  XCircle,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { isStrongPassword, passwordHint } from '../../formValidation'
import ThemeToggle from '../ThemeToggle'
import { ADMIN_INPUT_BASE } from './adminInputStyles'
import {
  canViewActivityLog,
  createAdminAccount,
  getAdminAccounts,
  getAdminActivityLogs,
  getAdminErrorMessage,
  getAdminNotifications,
  isAdminUnauthorizedError,
  updateAdminAccount,
  updateAdminLogRetentionHold,
  updateAdminPassword,
  type AdminActivityLog,
  type AdminActivityLogsData,
  type AdminNotificationsData,
  type AdminSecurityLog,
  type AdminLogHoldReason,
  type AdminRole,
  type AdminUser,
} from '../../services/adminApi'

export function AdminNotificationsSection({
  onUnauthorized,
  onNavigateSection,
  onInspectLead,
  refreshNonce,
}: {
  onUnauthorized: () => void
  onNavigateSection: (sec: 'enquiries' | 'applications' | 'leads') => void
  onInspectLead: (id: string) => void
  refreshNonce: number
}) {
  const [loading, setLoading] = useState(true)
  const [data, setData] = useState<AdminNotificationsData | null>(null)

  useEffect(() => {
    let active = true
    const timer = window.setTimeout(() => {
      setLoading(true)
      void getAdminNotifications()
        .then((res) => {
          if (active) setData(res)
        })
        .catch((err) => {
          if (!active) return
          if (isAdminUnauthorizedError(err)) {
            onUnauthorized()
            return
          }
          toast.error(getAdminErrorMessage(err))
        })
        .finally(() => {
          if (active) setLoading(false)
        })
    }, 0)

    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [onUnauthorized, refreshNonce])

  if (loading || !data) {
    return (
      <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white py-14 text-sm text-slate-500 dark:border-white/10 dark:bg-[#0d1c36]">
        <LoaderCircle size={20} className="mr-2 animate-spin text-blue-600" />
        Loading notifications &amp; follow-up reminders...
      </div>
    )
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2 text-xs">
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-white/10 dark:bg-[#0d1c36]">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <Inbox size={16} className="text-blue-600 dark:text-sky-400" />
            New &amp; Pending Enquiries ({data.newLeads.length + data.pendingLeads.length})
          </h3>
          <button
            type="button"
            onClick={() => onNavigateSection('enquiries')}
            className="font-bold text-blue-600 hover:underline dark:text-sky-300"
          >
            Open Enquiries
          </button>
        </div>
        {data.newLeads.length === 0 && data.pendingLeads.length === 0 ? (
          <p className="py-6 text-center text-slate-400">All incoming enquiries are reviewed.</p>
        ) : (
          <ul className="space-y-2">
            {[...data.newLeads, ...data.pendingLeads].map((lead) => (
              <li
                key={lead._id}
                className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3.5 py-2.5 dark:bg-white/5"
              >
                <div className="min-w-0">
                  <p className="truncate font-bold text-slate-900 dark:text-white">
                    {lead.name}
                  </p>
                  <p className="truncate text-slate-500 dark:text-slate-400">
                    {lead.subject}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onInspectLead(lead._id)}
                  className="shrink-0 font-bold text-blue-600 hover:underline dark:text-sky-300"
                >
                  Review
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-white/10 dark:bg-[#0d1c36]">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <Briefcase size={16} className="text-emerald-600 dark:text-emerald-400" />
            New Job Applications ({data.newApplications.length})
          </h3>
          <button
            type="button"
            onClick={() => onNavigateSection('applications')}
            className="font-bold text-blue-600 hover:underline dark:text-sky-300"
          >
            Open Applications
          </button>
        </div>
        {data.newApplications.length === 0 ? (
          <p className="py-6 text-center text-slate-400">No new unreviewed job applications.</p>
        ) : (
          <ul className="space-y-2">
            {data.newApplications.map((app) => (
              <li
                key={app._id}
                className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3.5 py-2.5 dark:bg-white/5"
              >
                <div className="min-w-0">
                  <p className="truncate font-bold text-slate-900 dark:text-white">
                    {app.fullName}
                  </p>
                  <p className="truncate text-slate-500 dark:text-slate-400">
                    {app.position} · {app.email}
                  </p>
                </div>
                <span className="shrink-0 text-[10.5px] text-slate-400">
                  {new Date(app.createdAt).toLocaleDateString()}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-white/10 dark:bg-[#0d1c36]">
        <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <CalendarClock size={16} className="text-amber-500" />
          Follow-up Reminders ({data.followUpReminders.length})
        </h3>
        {data.followUpReminders.length === 0 ? (
          <p className="py-6 text-center text-slate-400">No upcoming or overdue follow-up reminders.</p>
        ) : (
          <ul className="space-y-2">
            {data.followUpReminders.map((item) => (
              <li
                key={item._id}
                className="flex items-start justify-between gap-2 rounded-xl border border-amber-200/70 bg-amber-50/50 px-3.5 py-2.5 dark:border-amber-400/25 dark:bg-amber-500/10"
              >
                <div className="min-w-0">
                  <p className="font-bold text-slate-900 dark:text-white">
                    {item.name} · {item.subject}
                  </p>
                  <p className="text-amber-800 dark:text-amber-200">
                    Due {item.followUpDate.slice(0, 10)}
                    {item.followUpNote ? ` — ${item.followUpNote}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onInspectLead(item._id)}
                  className="shrink-0 font-bold text-blue-700 hover:underline dark:text-sky-300"
                >
                  Open
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-white/10 dark:bg-[#0d1c36]">
        <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <Bell size={16} className="text-blue-600 dark:text-sky-400" />
          Recent Admin Activity
        </h3>
        {data.adminActivity.length === 0 ? (
          <p className="py-6 text-center text-slate-400">No admin actions recorded yet.</p>
        ) : (
          <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {data.adminActivity.map((log) => (
              <li
                key={log._id}
                className="rounded-xl bg-slate-50 px-3 py-2 dark:bg-white/5"
              >
                <p className="font-semibold text-slate-800 dark:text-slate-100">
                  {log.summary}
                </p>
                <p className="mt-0.5 text-[10.5px] text-slate-400">
                  @{log.actorUsername} ·{' '}
                  {new Date(log.createdAt).toLocaleString()}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

export function AdminSettingsSection({
  adminUser,
  expiresAt,
  onUnauthorized,
  refreshNonce,
}: {
  adminUser: AdminUser
  expiresAt: string | null
  onUnauthorized: () => void
  refreshNonce: number
}) {
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [updatingPassword, setUpdatingPassword] = useState(false)

  const canManageAdmins = canViewActivityLog(adminUser)

  const [accounts, setAccounts] = useState<AdminUser[]>([])
  const [newUsername, setNewUsername] = useState('')
  const [newAccountPassword, setNewAccountPassword] = useState('')
  const [newRole, setNewRole] = useState<AdminRole>('hr_manager')
  const [creatingAccount, setCreatingAccount] = useState(false)

  useEffect(() => {
    let active = true
    const timer = window.setTimeout(() => {
      if (canManageAdmins) {
        void getAdminAccounts()
          .then((res) => {
            if (active) setAccounts(res)
          })
          .catch((err) => {
            if (!active) return
            if (isAdminUnauthorizedError(err)) {
              onUnauthorized()
              return
            }
            toast.error(getAdminErrorMessage(err))
          })
      }
    }, 0)

    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [canManageAdmins, onUnauthorized, refreshNonce])

  const handlePasswordSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (updatingPassword) return
    if (!isStrongPassword(newPassword)) {
      toast.error(passwordHint)
      return
    }
    if (newPassword !== confirmPassword) {
      toast.error('New password and confirmation do not match.')
      return
    }

    setUpdatingPassword(true)
    try {
      const msg = await updateAdminPassword({ currentPassword, newPassword })
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      toast.success(msg)
    } catch (err) {
      if (isAdminUnauthorizedError(err)) {
        onUnauthorized()
        return
      }
      toast.error(getAdminErrorMessage(err))
    } finally {
      setUpdatingPassword(false)
    }
  }

  const handleCreateAccount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (creatingAccount) return
    if (newUsername.trim().length < 3) {
      toast.error('Enter a username with at least 3 characters.')
      return
    }
    if (!isStrongPassword(newAccountPassword)) {
      toast.error(passwordHint)
      return
    }

    const defaultPermsByRole: Record<AdminRole, string[]> = {
      admin: ['*'],
      super_admin: ['*'],
      hr_manager: ['careers:manage', 'chatbot:view'],
      sales_manager: ['leads:manage', 'chatbot:view'],
    }

    setCreatingAccount(true)
    try {
      const created = await createAdminAccount({
        username: newUsername.trim(),
        password: newAccountPassword,
        role: newRole,
        permissions: defaultPermsByRole[newRole],
      })
      setAccounts((prev) => [...prev, created])
      setNewUsername('')
      setNewAccountPassword('')
      toast.success(`Admin account @${created.username} created.`)
    } catch (err) {
      if (isAdminUnauthorizedError(err)) {
        onUnauthorized()
        return
      }
      toast.error(getAdminErrorMessage(err))
    } finally {
      setCreatingAccount(false)
    }
  }

  const handleToggleAccount = async (account: AdminUser) => {
    try {
      const updated = await updateAdminAccount(account._id, {
        isActive: !account.isActive,
      })
      setAccounts((prev) =>
        prev.map((a) => (a._id === account._id ? updated : a)),
      )
      toast.success(
        `@${updated.username} ${updated.isActive ? 'activated' : 'deactivated'}.`,
      )
    } catch (err) {
      if (isAdminUnauthorizedError(err)) {
        onUnauthorized()
        return
      }
      toast.error(getAdminErrorMessage(err))
    }
  }

  return (
    <div className="space-y-6 text-xs">
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-white/10 dark:bg-[#0d1c36]">
        <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <Sun size={16} className="text-amber-500" />
          Appearance
        </h2>
        <p className="mt-2 text-slate-500 dark:text-slate-400">
          Choose the theme used across the website and admin dashboard. Light
          mode is the default.
        </p>
        <div className="mt-4 max-w-lg">
          <ThemeToggle variant="segmented" />
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-white/10 dark:bg-[#0d1c36]">
          <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <ShieldCheck size={16} className="text-blue-600 dark:text-sky-400" />
            Administrator Session &amp; RBAC Profile
          </h2>
          <dl className="mt-4 space-y-3">
            <div>
              <dt className="font-bold uppercase tracking-wider text-slate-400">
                Username
              </dt>
              <dd className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                @{adminUser.username}
              </dd>
            </div>
            <div>
              <dt className="font-bold uppercase tracking-wider text-slate-400">
                Role &amp; Permissions
              </dt>
              <dd className="mt-0.5 font-semibold capitalize text-slate-900 dark:text-white">
                {adminUser.role.replace('_', ' ')} (
                {adminUser.permissions.join(', ')})
              </dd>
            </div>
            <div>
              <dt className="font-bold uppercase tracking-wider text-slate-400">
                Account Created
              </dt>
              <dd className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                {adminUser.createdAt
                  ? new Date(adminUser.createdAt).toLocaleString()
                  : '—'}
              </dd>
            </div>
            <div>
              <dt className="font-bold uppercase tracking-wider text-slate-400">
                Session Expires
              </dt>
              <dd className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                {expiresAt
                  ? new Date(expiresAt).toLocaleString()
                  : 'Browser session (expires when browser closes)'}
              </dd>
            </div>
          </dl>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-white/10 dark:bg-[#0d1c36]">
          <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <KeyRound size={15} className="text-blue-600 dark:text-sky-400" />
            Change Password
          </h2>
          <form onSubmit={handlePasswordSubmit} className="mt-4 space-y-3">
            <input
              type="password"
              value={currentPassword}
              required
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Current password"
              autoComplete="current-password"
              className={`w-full rounded-xl px-3 py-2 font-medium ${ADMIN_INPUT_BASE}`}
            />
            <input
              type="password"
              value={newPassword}
              required
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password"
              autoComplete="new-password"
              className={`w-full rounded-xl px-3 py-2 font-medium ${ADMIN_INPUT_BASE}`}
            />
            <p className="text-slate-600 dark:text-slate-300">{passwordHint}</p>
            <input
              type="password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Confirm new password"
              autoComplete="new-password"
              className={`w-full rounded-xl px-3 py-2 font-medium ${ADMIN_INPUT_BASE}`}
            />
            <button
              type="submit"
              disabled={updatingPassword}
              className="rounded-xl bg-blue-600 px-4 py-2 font-bold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {updatingPassword ? 'Updating...' : 'Save New Password'}
            </button>
          </form>
        </div>
      </div>

      {canManageAdmins && (
        <div className="grid gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-white/10 dark:bg-[#0d1c36]">
            <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <UserPlus size={15} className="text-blue-600 dark:text-sky-400" />
              Add Authorized Team Admin Account
            </h3>
            <form onSubmit={handleCreateAccount} className="space-y-3">
              <input
                required
                minLength={3}
                maxLength={80}
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="Username (e.g. hr_hyderabad)"
                className={`w-full rounded-xl px-3 py-2 font-medium ${ADMIN_INPUT_BASE}`}
              />
              <input
                required
                minLength={8}
                type="password"
                value={newAccountPassword}
                onChange={(e) => setNewAccountPassword(e.target.value)}
                placeholder="Password"
                autoComplete="new-password"
                className={`w-full rounded-xl px-3 py-2 font-medium ${ADMIN_INPUT_BASE}`}
              />
              <p className="text-slate-600 dark:text-slate-300">{passwordHint}</p>
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as AdminRole)}
                className={`w-full rounded-xl px-3 py-2 font-semibold ${ADMIN_INPUT_BASE}`}
              >
                <option value="hr_manager">HR Manager (Careers &amp; Chatbot)</option>
                <option value="sales_manager">Sales Manager (Leads &amp; Chatbot)</option>
                <option value="admin">Full Administrator</option>
              </select>
              <button
                type="submit"
                disabled={creatingAccount}
                className="rounded-xl bg-[#164e8a] px-4 py-2 font-bold text-white hover:bg-[#1d5fa8] disabled:opacity-60"
              >
                {creatingAccount ? 'Creating...' : 'Provision Account'}
              </button>
            </form>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-white/10 dark:bg-[#0d1c36]">
            <h3 className="mb-3 text-sm font-bold text-slate-900 dark:text-white">
              Admin Accounts ({accounts.length})
            </h3>
            <ul className="space-y-2">
              {accounts.map((acc) => (
                <li
                  key={acc._id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 dark:bg-white/5"
                >
                  <div>
                    <p className="font-bold text-slate-900 dark:text-white">
                      @{acc.username}
                    </p>
                    <p className="text-[10.5px] uppercase text-slate-500">
                      {acc.role.replace('_', ' ')} ·{' '}
                      {acc.isActive ? 'Active' : 'Disabled'}
                    </p>
                  </div>
                  {acc._id !== adminUser._id && (
                    <button
                      type="button"
                      onClick={() => handleToggleAccount(acc)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 font-bold hover:bg-slate-100 dark:border-white/15"
                    >
                      {acc.isActive ? 'Disable' : 'Enable'}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {canManageAdmins && (
        <ActivityLogSection onUnauthorized={onUnauthorized} refreshNonce={refreshNonce} />
      )}
    </div>
  )
}

export function ActivityLogSection({
  onUnauthorized,
  refreshNonce,
}: {
  onUnauthorized: () => void
  refreshNonce: number
}) {
  const [logs, setLogs] = useState<AdminActivityLog[]>([])
  const [securityLogs, setSecurityLogs] = useState<AdminSecurityLog[]>([])
  const [logSummary, setLogSummary] =
    useState<AdminActivityLogsData['summary']>({
      totalLogs: 0,
      successfulLoginAttempts: 0,
      failedLoginAttempts: 0,
      securityAlerts: 0,
    })
  const [retentionPolicy, setRetentionPolicy] =
    useState<AdminActivityLogsData['retentionPolicy'] | null>(null)
  const [logWindowDays, setLogWindowDays] = useState<number | undefined>()
  const [logPage, setLogPage] = useState(1)
  const [logPageCount, setLogPageCount] = useState(1)
  const [updatingRetentionId, setUpdatingRetentionId] = useState<string | null>(
    null,
  )
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    const timer = window.setTimeout(() => {
      setLoading(true)
      setError('')
      void getAdminActivityLogs(logWindowDays, logPage)
        .then((res) => {
          if (!active) return
          setLogs(res.logs)
          setSecurityLogs(res.securityLogs)
          setLogSummary(res.summary)
          setRetentionPolicy(res.retentionPolicy)
          setLogPageCount(
            Math.max(
              1,
              Math.ceil(res.totalActivityLogs / res.pageSize),
              Math.ceil(res.totalSecurityLogs / res.pageSize),
            ),
          )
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
  }, [logPage, logWindowDays, onUnauthorized, refreshNonce])

  const handleUpdateLogRetention = async (
    type: 'activity' | 'security',
    id: string,
    reason: AdminLogHoldReason | '',
  ) => {
    const key = `${type}:${id}`
    setUpdatingRetentionId(key)
    try {
      const updated = await updateAdminLogRetentionHold(
        type,
        id,
        Boolean(reason),
        reason || undefined,
      )
      if (type === 'activity' && 'action' in updated) {
        setLogs((previous) =>
          previous.map((log) => (log._id === id ? updated : log)),
        )
      } else if (type === 'security' && 'eventType' in updated) {
        setSecurityLogs((previous) =>
          previous.map((log) => (log._id === id ? updated : log)),
        )
      }
      toast.success(
        reason ? 'Log placed on retention hold.' : 'Log retention hold released.',
      )
    } catch (err) {
      if (isAdminUnauthorizedError(err)) {
        onUnauthorized()
        return
      }
      toast.error(getAdminErrorMessage(err))
    } finally {
      setUpdatingRetentionId(null)
    }
  }

  const logMetrics = [
    { label: 'Total Logs', value: logSummary.totalLogs, Icon: Activity },
    {
      label: 'Successful Logins',
      value: logSummary.successfulLoginAttempts,
      Icon: LogIn,
    },
    {
      label: 'Failed Logins',
      value: logSummary.failedLoginAttempts,
      Icon: XCircle,
    },
    {
      label: 'Security Alerts',
      value: logSummary.securityAlerts,
      Icon: AlertTriangle,
    },
  ]
  const defaultVisibleDays = retentionPolicy?.dashboardVisibleDays ?? 30
  const selectedLogWindow = logWindowDays ?? defaultVisibleDays
  const logWindowOptions = [
    ...new Set([
      defaultVisibleDays,
      retentionPolicy?.securityLogDays ?? 180,
    ]),
  ].sort((a, b) => a - b)

  if (loading) return <p role="status" className="text-sm">Loading activity logs…</p>
  if (error) return <p role="alert" className="text-sm text-rose-500">{error}</p>

  return (
        <section className="text-xs rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-white/10 dark:bg-[#0d1c36]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <ShieldAlert size={16} className="text-blue-600 dark:text-sky-400" />
                Security &amp; Admin Activity Logs
              </h3>
              <p className="mt-1 max-w-3xl text-slate-500 dark:text-slate-400">
                Recent activity logs are displayed for {defaultVisibleDays} days.
                Required security and audit records are retained securely
                according to the applicable retention policy.
              </p>
            </div>
            <label className="flex items-center gap-2 font-semibold text-slate-600 dark:text-slate-300">
              Log window
              <select
                value={selectedLogWindow}
                onChange={(event) => {
                  setLogPage(1)
                  setLogWindowDays(Number(event.currentTarget.value))
                }}
                className={`rounded-lg px-2.5 py-1.5 ${ADMIN_INPUT_BASE}`}
              >
                {logWindowOptions.map((days) => (
                  <option key={days} value={days}>
                    {days === defaultVisibleDays
                      ? `Recent ${days} days`
                      : `Security archive · ${days} days`}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            {logMetrics.map(({ label, value, Icon }) => (
              <div
                key={label}
                className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-white/10 dark:bg-white/5"
              >
                <p className="flex items-center gap-1.5 font-semibold text-slate-500 dark:text-slate-400">
                  <Icon size={13} className="text-blue-600 dark:text-sky-400" />
                  {label}
                </p>
                <p className="mt-1 text-lg font-extrabold text-slate-900 dark:text-white">
                  {value}
                </p>
              </div>
            ))}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-white/10 dark:bg-white/5">
              <p className="flex items-center gap-1.5 font-semibold text-slate-500 dark:text-slate-400">
                <Clock3 size={13} className="text-blue-600 dark:text-sky-400" />
                Log Retention Period
              </p>
              <p className="mt-1 text-sm font-extrabold text-slate-900 dark:text-white">
                {retentionPolicy?.adminActivityDays ?? 30} /{' '}
                {retentionPolicy?.securityLogDays ?? 180} days
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400">
                Admin activity / security
              </p>
            </div>
          </div>

          <div className="mt-5 space-y-5">
            <section>
              <h4 className="mb-2 font-bold text-slate-800 dark:text-slate-100">
                Security Logs
              </h4>
              {securityLogs.length === 0 ? (
                <p className="rounded-xl bg-slate-50 px-3 py-4 text-center text-slate-400 dark:bg-white/5">
                  No security events in this log window.
                </p>
              ) : (
                <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {securityLogs.map((log) => (
                    <div
                      key={log._id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2 dark:bg-white/5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                              log.severity === 'info'
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200'
                            }`}
                          >
                            {log.eventType.replaceAll('_', ' ')}
                          </span>
                          {log.retentionExempt && (
                            <span className="rounded-md bg-violet-100 px-1.5 py-0.5 text-[10px] font-bold text-violet-700 dark:bg-violet-500/15 dark:text-violet-300">
                              {log.retentionHoldReason === 'legal_hold'
                                ? 'Legal hold'
                                : 'Investigation hold'}
                            </span>
                          )}
                          {!log.retentionClassified && (
                            <span className="text-[10px] text-amber-700 dark:text-amber-300">
                              Legacy retention review pending
                            </span>
                          )}
                        </div>
                        <p className="mt-1 font-semibold text-slate-800 dark:text-slate-100">
                          {log.summary}
                        </p>
                        <p className="mt-0.5 text-[10.5px] text-slate-400">
                          {log.actorUsername
                            ? `@${log.actorUsername}`
                            : 'Unattributed attempt'}{' '}
                          · {new Date(log.createdAt).toLocaleString()}
                        </p>
                      </div>
                      <select
                        aria-label={`Retention hold for security log ${log._id}`}
                        value={
                          log.retentionExempt
                            ? log.retentionHoldReason || ''
                            : ''
                        }
                        disabled={updatingRetentionId === `security:${log._id}`}
                        onChange={(event) => {
                          const value = event.currentTarget.value
                          if (
                            value === '' ||
                            value === 'legal_hold' ||
                            value === 'security_investigation'
                          ) {
                            void handleUpdateLogRetention(
                              'security',
                              log._id,
                              value,
                            )
                          }
                        }}
                        className={`max-w-full rounded-lg px-2 py-1 ${ADMIN_INPUT_BASE}`}
                      >
                        <option value="">Routine retention</option>
                        <option value="legal_hold">Legal hold</option>
                        <option value="security_investigation">
                          Investigation hold
                        </option>
                      </select>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section>
              <h4 className="mb-2 font-bold text-slate-800 dark:text-slate-100">
                Recent Admin Activities
              </h4>
              {logs.length === 0 ? (
                <p className="rounded-xl bg-slate-50 px-3 py-4 text-center text-slate-400 dark:bg-white/5">
                  No admin activities in this log window.
                </p>
              ) : (
                <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {logs.map((log) => (
                    <div
                      key={log._id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2 dark:bg-white/5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-md bg-blue-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-blue-700 dark:bg-blue-500/20 dark:text-sky-300">
                            {log.action}
                          </span>
                          {log.retentionExempt && (
                            <span className="rounded-md bg-violet-100 px-1.5 py-0.5 text-[10px] font-bold text-violet-700 dark:bg-violet-500/15 dark:text-violet-300">
                              {log.retentionHoldReason === 'legal_hold'
                                ? 'Legal hold'
                                : 'Investigation hold'}
                            </span>
                          )}
                          {!log.retentionClassified && (
                            <span className="text-[10px] text-amber-700 dark:text-amber-300">
                              Legacy retention review pending
                            </span>
                          )}
                        </div>
                        <p className="mt-1 font-semibold text-slate-800 dark:text-slate-100">
                          {log.summary}
                        </p>
                        <p className="mt-0.5 text-[10.5px] text-slate-400">
                          @{log.actorUsername} ·{' '}
                          {new Date(log.createdAt).toLocaleString()}
                        </p>
                      </div>
                      <select
                        aria-label={`Retention hold for admin activity log ${log._id}`}
                        value={
                          log.retentionExempt
                            ? log.retentionHoldReason || ''
                            : ''
                        }
                        disabled={updatingRetentionId === `activity:${log._id}`}
                        onChange={(event) => {
                          const value = event.currentTarget.value
                          if (
                            value === '' ||
                            value === 'legal_hold' ||
                            value === 'security_investigation'
                          ) {
                            void handleUpdateLogRetention(
                              'activity',
                              log._id,
                              value,
                            )
                          }
                        }}
                        className={`max-w-full rounded-lg px-2 py-1 ${ADMIN_INPUT_BASE}`}
                      >
                        <option value="">Routine retention</option>
                        <option value="legal_hold">Legal hold</option>
                        <option value="security_investigation">
                          Investigation hold
                        </option>
                      </select>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {logPageCount > 1 && (
            <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs dark:border-white/10">
              <span className="text-slate-500 dark:text-slate-400">
                Page {logPage} of {logPageCount}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={logPage <= 1}
                  onClick={() => setLogPage((page) => Math.max(1, page - 1))}
                  className="rounded-lg border border-slate-200 px-3 py-1 font-semibold disabled:opacity-40 dark:border-white/15"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={logPage >= logPageCount}
                  onClick={() =>
                    setLogPage((page) => Math.min(logPageCount, page + 1))
                  }
                  className="rounded-lg border border-slate-200 px-3 py-1 font-semibold disabled:opacity-40 dark:border-white/15"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </section>
  )
}
