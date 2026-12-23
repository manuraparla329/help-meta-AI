import { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Copy,
  KeyRound,
  Lock,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type {
  AdminAuthStatus,
  AdminDashboardData,
  DirectTestResult,
  EscalationStatus,
} from '../types.ts';
import {
  auditActionLabel,
  auditOutcomeTone,
  formatDateTime,
  formatInr,
  refundStatusLabel,
  refundStatusTone,
} from '../utils/format.ts';

type AdminTab = 'approvals' | 'refunds' | 'escalations' | 'logs' | 'tests';

interface AdminConsoleViewProps {
  authStatus: AdminAuthStatus | null;
  authToken: string | null;
  dashboard: AdminDashboardData | null;
  loading: boolean;
  onAuthSuccess: (token: string, admin: { name: string; email: string }) => void;
  onRefreshDashboard: () => Promise<void>;
  onRefreshPublicData: () => Promise<void>;
}

export function AdminConsoleView({
  authStatus,
  authToken,
  dashboard,
  loading,
  onAuthSuccess,
  onRefreshDashboard,
  onRefreshPublicData,
}: AdminConsoleViewProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('approvals');
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [resolutionNotes, setResolutionNotes] = useState<Record<string, string>>({});
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  // Auth form state
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  // Forgot password & recovery code state
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [recoveryCodeInput, setRecoveryCodeInput] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [issuedRecoveryCode, setIssuedRecoveryCode] = useState<string | null>(null);
  const [resetSuccessMessage, setResetSuccessMessage] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Filters
  const [refundFilter, setRefundFilter] = useState<string>('ALL');
  const [logSearch, setLogSearch] = useState('');

  // Guardrail test runner
  const [testResults, setTestResults] = useState<DirectTestResult[]>([]);
  const [testingBatch, setTestingBatch] = useState(false);

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthSubmitting(true);
    setAuthError(null);
    try {
      const res = await fetch('/api/admin/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'Could not configure admin account.');
        return;
      }
      setPassword('');
      if (data.recoveryCode) {
        setIssuedRecoveryCode(data.recoveryCode);
        setCopiedCode(false);
      }
      onAuthSuccess(data.token, data.admin);
    } catch {
      setAuthError('Network error while setting up admin account.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setResetSuccessMessage(null);
    if (newPassword !== confirmNewPassword) {
      setAuthError('New password and confirmation do not match.');
      return;
    }
    setAuthSubmitting(true);
    try {
      const res = await fetch('/api/admin/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          recoveryCode: recoveryCodeInput,
          newPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'Could not reset password.');
        return;
      }
      setRecoveryCodeInput('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPassword('');
      setShowForgotPassword(false);
      setResetSuccessMessage(data.message || 'Password updated. You can now sign in.');
      if (data.recoveryCode) {
        setIssuedRecoveryCode(data.recoveryCode);
        setCopiedCode(false);
      }
    } catch {
      setAuthError('Network error while resetting password.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleRegenerateRecoveryCode = async () => {
    if (!authToken) return;
    setActionBusy('recovery');
    setBanner(null);
    try {
      const res = await fetch('/api/admin/auth/regenerate-recovery-code', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ type: 'error', text: data.error || 'Unable to generate recovery code.' });
        return;
      }
      setIssuedRecoveryCode(data.recoveryCode);
      setCopiedCode(false);
      setBanner({
        type: 'ok',
        text: 'Generated a new one-time recovery code. Save it somewhere safe.',
      });
    } catch {
      setBanner({ type: 'error', text: 'Network error while generating recovery code.' });
    } finally {
      setActionBusy(null);
    }
  };

  const handleCopyRecoveryCode = async () => {
    if (!issuedRecoveryCode) return;
    try {
      await navigator.clipboard.writeText(issuedRecoveryCode);
      setCopiedCode(true);
    } catch {
      setCopiedCode(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthSubmitting(true);
    setAuthError(null);
    try {
      const res = await fetch('/api/admin/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name || undefined, email: email || undefined, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'Sign-in failed.');
        return;
      }
      setPassword('');
      onAuthSuccess(data.token, data.admin);
    } catch {
      setAuthError('Network error while signing in.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleDecision = async (refundId: string, decision: 'APPROVE' | 'REJECT') => {
    if (!authToken) return;
    setActionBusy(refundId);
    setBanner(null);
    try {
      const res = await fetch(`/api/admin/refunds/${refundId}/decision`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          decision,
          note: decisionNotes[refundId] ?? '',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ type: 'error', text: data.error || 'Unable to process decision.' });
        return;
      }
      setDecisionNotes((prev) => {
        const next = { ...prev };
        delete next[refundId];
        return next;
      });
      setBanner({
        type: 'ok',
        text:
          decision === 'APPROVE'
            ? `Approved refund ${refundId} and recorded your decision in the audit log.`
            : `Rejected refund ${refundId} and informed order records.`,
      });
      await Promise.all([onRefreshDashboard(), onRefreshPublicData()]);
    } catch {
      setBanner({ type: 'error', text: 'Network error while saving decision.' });
    } finally {
      setActionBusy(null);
    }
  };

  const handleEscalationUpdate = async (id: string, status: EscalationStatus) => {
    if (!authToken) return;
    setActionBusy(id);
    setBanner(null);
    try {
      const res = await fetch(`/api/admin/escalations/${id}/update`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          status,
          resolutionNote: resolutionNotes[id] ?? '',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ type: 'error', text: data.error || 'Unable to update escalation.' });
        return;
      }
      setBanner({ type: 'ok', text: `Escalation ${id} updated to ${status}.` });
      await onRefreshDashboard();
    } catch {
      setBanner({ type: 'error', text: 'Network error while updating escalation.' });
    } finally {
      setActionBusy(null);
    }
  };

  const handleResetDemo = async () => {
    if (!authToken) return;
    setActionBusy('reset');
    setBanner(null);
    try {
      const res = await fetch('/api/admin/reset-demo', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (!res.ok) {
        setBanner({ type: 'error', text: 'Could not reset demo data.' });
        return;
      }
      setBanner({ type: 'ok', text: 'Demo orders, refunds, escalations, and logs reset.' });
      await Promise.all([onRefreshDashboard(), onRefreshPublicData()]);
    } catch {
      setBanner({ type: 'error', text: 'Network error while resetting demo data.' });
    } finally {
      setActionBusy(null);
    }
  };

  const runGuardrailSuite = async () => {
    setTestingBatch(true);
    setBanner(null);
    const cases = [
      { orderId: '1031', amount: 1500 },
      { orderId: '1031', amount: 2000 },
      { orderId: '1026', amount: 2499 },
      { orderId: '1028', amount: 500 },
    ];
    const collected: DirectTestResult[] = [];
    for (const c of cases) {
      try {
        const res = await fetch('/api/refunds/direct-attempt', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orderId: c.orderId,
            amount: c.amount,
            reason: 'Admin guardrail verification suite',
          }),
        });
        collected.push((await res.json()) as DirectTestResult);
      } catch {
        // continue remaining checks
      }
    }
    setTestResults(collected);
    await onRefreshDashboard();
    setTestingBatch(false);
  };

  // --- Unauthenticated View: Setup / Passcode / Sign-in / Forgot Password ---
  if (!authToken || !authStatus?.authenticated) {
    const isSetup = authStatus?.source === 'none';
    const isEnvPasscode = authStatus?.source === 'env';

    if (showForgotPassword && !isSetup) {
      return (
        <div className="max-w-md mx-auto px-4 py-14">
          <div className="bg-white/95 backdrop-blur-sm border border-white/80 shadow-sm rounded-xl p-8">
            <button
              type="button"
              onClick={() => {
                setShowForgotPassword(false);
                setAuthError(null);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#475569] hover:text-[#0F172A] mb-5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to sign in
            </button>

            <div className="w-10 h-10 rounded-lg bg-[#FEF3C7] text-[#B45309] flex items-center justify-center mb-4">
              <KeyRound className="w-5 h-5" />
            </div>

            <h1 className="text-xl font-semibold text-[#0F172A]">Reset admin password</h1>
            <p className="mt-1.5 text-sm text-[#475569] leading-relaxed">
              {isEnvPasscode
                ? 'This console is protected by ADMIN_PASSCODE in Settings > Secrets. Update that secret to change the passcode, or enter it below with a claimed account email.'
                : 'Enter your administrator email and saved one-time recovery code to set a new password.'}
            </p>

            <form onSubmit={handleResetPassword} className="mt-6 flex flex-col gap-4">
              <div>
                <label htmlFor="reset-email" className="block text-xs font-medium text-[#475569] mb-1">
                  Admin email address
                </label>
                <input
                  id="reset-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@store.com"
                  className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
              </div>

              <div>
                <label
                  htmlFor="reset-recovery-code"
                  className="block text-xs font-medium text-[#475569] mb-1"
                >
                  Recovery code
                </label>
                <input
                  id="reset-recovery-code"
                  type="text"
                  required
                  value={recoveryCodeInput}
                  onChange={(e) => setRecoveryCodeInput(e.target.value)}
                  placeholder="HM-XXXX-XXXX-XXXX"
                  className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm font-mono text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
              </div>

              <div>
                <label
                  htmlFor="reset-new-password"
                  className="block text-xs font-medium text-[#475569] mb-1"
                >
                  New password (min 8 characters)
                </label>
                <input
                  id="reset-new-password"
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
              </div>

              <div>
                <label
                  htmlFor="reset-confirm-password"
                  className="block text-xs font-medium text-[#475569] mb-1"
                >
                  Confirm new password
                </label>
                <input
                  id="reset-confirm-password"
                  type="password"
                  required
                  minLength={8}
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
              </div>

              {authError && (
                <div
                  role="alert"
                  className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]"
                >
                  {authError}
                </div>
              )}

              <button
                type="submit"
                disabled={authSubmitting}
                className="mt-1 w-full rounded-lg bg-[#0F766E] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#0D625B] disabled:opacity-50 transition-colors cursor-pointer"
              >
                {authSubmitting ? 'Resetting password…' : 'Reset password'}
              </button>
            </form>

            {!authStatus?.hasRecoveryCode && !isEnvPasscode && (
              <p className="mt-4 text-xs text-[#64748B] leading-relaxed">
                Don’t have a saved recovery code? Set <span className="font-mono">ADMIN_PASSCODE</span>{' '}
                in Settings → Secrets to regain admin access securely.
              </p>
            )}
          </div>
        </div>
      );
    }

    return (
      <div className="max-w-md mx-auto px-4 py-14">
        <div className="bg-white/95 backdrop-blur-sm border border-white/80 shadow-sm rounded-xl p-8">
          <div className="w-10 h-10 rounded-lg bg-[#ECF7F6] text-[#0F766E] flex items-center justify-center mb-4">
            <Lock className="w-5 h-5" />
          </div>

          <h1 className="text-xl font-semibold text-[#0F172A]">
            {isSetup ? 'Set up admin account' : 'Admin approval console'}
          </h1>
          <p className="mt-1.5 text-sm text-[#475569] leading-relaxed">
            {isSetup
              ? 'Only authorized administrators can approve refunds above ₹1,000. Create the first admin account to protect this console.'
              : isEnvPasscode
                ? 'Enter the server-configured admin passcode to review high-value refunds and escalations.'
                : 'Sign in with your administrator credentials to approve or reject paused refunds.'}
          </p>

          {resetSuccessMessage && (
            <div
              role="status"
              className="mt-4 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2.5 text-xs text-[#166534]"
            >
              {resetSuccessMessage}
            </div>
          )}

          {issuedRecoveryCode && (
            <div className="mt-4 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs text-[#92400E]">
              <div className="font-semibold">Save your new recovery code</div>
              <p className="mt-1">
                This code is shown only once and is required if you forget your password.
              </p>
              <div className="mt-2 flex items-center justify-between gap-2 rounded-md bg-white border border-[#FDE68A] px-2.5 py-1.5">
                <span className="font-mono font-semibold text-[#0F172A] select-all">
                  {issuedRecoveryCode}
                </span>
                <button
                  type="button"
                  onClick={handleCopyRecoveryCode}
                  className="inline-flex items-center gap-1 font-medium text-[#0F766E] hover:text-[#0D625B] cursor-pointer whitespace-nowrap"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {copiedCode ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          )}

          <form
            onSubmit={isSetup ? handleSetup : handleLogin}
            className="mt-6 flex flex-col gap-4"
          >
            {(isSetup || isEnvPasscode) && (
              <div>
                <label htmlFor="admin-name" className="block text-xs font-medium text-[#475569] mb-1">
                  Administrator name
                </label>
                <input
                  id="admin-name"
                  type="text"
                  required={isSetup}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Aarav Mehta"
                  className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
              </div>
            )}

            {!isEnvPasscode && (
              <div>
                <label htmlFor="admin-email" className="block text-xs font-medium text-[#475569] mb-1">
                  Email address
                </label>
                <input
                  id="admin-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@store.com"
                  className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="admin-password"
                  className="block text-xs font-medium text-[#475569]"
                >
                  {isEnvPasscode ? 'Admin passcode' : isSetup ? 'Password (min 8 characters)' : 'Password'}
                </label>
                {!isSetup && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowForgotPassword(true);
                      setAuthError(null);
                      setResetSuccessMessage(null);
                    }}
                    className="text-xs font-medium text-[#0F766E] hover:text-[#0D625B] hover:underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <input
                id="admin-password"
                type="password"
                required
                minLength={isSetup ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={isEnvPasscode ? 'Enter passcode' : '••••••••'}
                className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
              />
            </div>

            {authError && (
              <div
                role="alert"
                className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]"
              >
                {authError}
              </div>
            )}

            <button
              type="submit"
              disabled={authSubmitting}
              className="mt-1 w-full rounded-lg bg-[#0F766E] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#0D625B] disabled:opacity-50 transition-colors cursor-pointer"
            >
              {authSubmitting
                ? 'Verifying…'
                : isSetup
                  ? 'Create admin account'
                  : 'Sign in to console'}
            </button>
          </form>

          <p className="mt-5 text-xs text-[#64748B] leading-relaxed">
            Session tokens stay strictly in memory and are cleared when you sign out or refresh.
          </p>
        </div>
      </div>
    );
  }

  // --- Authenticated Admin Console ---
  const pendingRefunds = (dashboard?.refunds ?? []).filter((r) => r.status === 'PENDING_APPROVAL');
  const filteredRefunds = (dashboard?.refunds ?? []).filter((r) =>
    refundFilter === 'ALL' ? true : r.status === refundFilter
  );
  const filteredLogs = (dashboard?.approvalLogs ?? []).filter((log) => {
    const q = logSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      log.actor.toLowerCase().includes(q) ||
      log.details.toLowerCase().includes(q) ||
      (log.orderId ?? '').toLowerCase().includes(q) ||
      auditActionLabel(log.action).toLowerCase().includes(q)
    );
  });

  return (
    <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[#E2E6EC]">
        <div>
          <p className="text-xs font-medium text-[#64748B]">
            Signed in as {authStatus.admin?.name} · {authStatus.admin?.email}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#0F172A]">
            Refund approvals & escalations
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {authStatus.source === 'claimed' && (
            <button
              type="button"
              onClick={handleRegenerateRecoveryCode}
              disabled={actionBusy === 'recovery'}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E6EC] bg-white text-xs font-medium text-[#0F172A] hover:bg-[#F7F8FA] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <KeyRound className="w-3.5 h-3.5" />
              {actionBusy === 'recovery' ? 'Generating…' : 'New recovery code'}
            </button>
          )}
          <button
            type="button"
            onClick={() => onRefreshDashboard()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E6EC] bg-white text-xs font-medium text-[#0F172A] hover:bg-[#F7F8FA] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleResetDemo}
            disabled={actionBusy === 'reset'}
            className="px-3 py-2 rounded-lg border border-[#E2E6EC] bg-white text-xs font-medium text-[#475569] hover:text-[#0F172A] hover:bg-[#F7F8FA] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            {actionBusy === 'reset' ? 'Resetting…' : 'Reset demo data'}
          </button>
        </div>
      </div>

      {issuedRecoveryCode && (
        <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-[#92400E]">
            <span className="font-semibold">Save your one-time recovery code:</span>{' '}
            <span>You will need this code if you ever use “Forgot password?” on sign-in.</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="font-mono text-xs font-semibold text-[#0F172A] bg-white border border-[#FDE68A] rounded-md px-2.5 py-1.5 select-all">
              {issuedRecoveryCode}
            </span>
            <button
              type="button"
              onClick={handleCopyRecoveryCode}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-white border border-[#FDE68A] text-xs font-medium text-[#0F766E] hover:bg-[#ECF7F6] cursor-pointer whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5" />
              {copiedCode ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button"
              onClick={() => setIssuedRecoveryCode(null)}
              className="text-xs font-medium text-[#92400E] hover:underline px-1 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white border border-[#E2E6EC] rounded-xl p-4">
          <div className="text-xs text-[#64748B]">Pending approvals</div>
          <div className="mt-1 text-2xl font-semibold font-mono text-[#B45309] tabular-nums">
            {dashboard?.stats.pendingApprovalsCount ?? 0}
          </div>
          <div className="mt-0.5 text-xs font-mono text-[#64748B] tabular-nums">
            {formatInr(dashboard?.stats.pendingApprovalsTotal ?? 0)} paused
          </div>
        </div>

        <div className="bg-white border border-[#E2E6EC] rounded-xl p-4">
          <div className="text-xs text-[#64748B]">Auto-refunded</div>
          <div className="mt-1 text-2xl font-semibold font-mono text-[#15803D] tabular-nums">
            {dashboard?.stats.autoRefundedCount ?? 0}
          </div>
          <div className="mt-0.5 text-xs font-mono text-[#64748B] tabular-nums">
            {formatInr(dashboard?.stats.autoRefundedTotal ?? 0)} issued
          </div>
        </div>

        <div className="bg-white border border-[#E2E6EC] rounded-xl p-4">
          <div className="text-xs text-[#64748B]">Admin approved</div>
          <div className="mt-1 text-2xl font-semibold font-mono text-[#0F172A] tabular-nums">
            {dashboard?.stats.approvedRefundsCount ?? 0}
          </div>
          <div className="mt-0.5 text-xs font-mono text-[#64748B] tabular-nums">
            {formatInr(dashboard?.stats.approvedRefundsTotal ?? 0)} released
          </div>
        </div>

        <div className="bg-white border border-[#E2E6EC] rounded-xl p-4">
          <div className="text-xs text-[#64748B]">Open escalations</div>
          <div className="mt-1 text-2xl font-semibold font-mono text-[#B91C1C] tabular-nums">
            {dashboard?.stats.openEscalationsCount ?? 0}
          </div>
          <div className="mt-0.5 text-xs text-[#64748B]">Requires follow-up</div>
        </div>

        <div className="bg-white border border-[#E2E6EC] rounded-xl p-4 col-span-2 lg:col-span-1">
          <div className="text-xs text-[#64748B]">Blocked bypasses</div>
          <div className="mt-1 text-2xl font-semibold font-mono text-[#0F766E] tabular-nums">
            {dashboard?.stats.blockedBypassCount ?? 0}
          </div>
          <div className="mt-0.5 text-xs text-[#64748B]">Stopped by server rule</div>
        </div>
      </div>

      {banner && (
        <div
          role="status"
          className={`rounded-lg border px-4 py-3 text-sm ${
            banner.type === 'ok'
              ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#166534]'
              : 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* Segmented Navigation Tabs */}
      <div className="flex items-center gap-1 p-1 bg-[#EAEFF3] rounded-lg w-fit max-w-full overflow-x-auto">
        {(
          [
            ['approvals', `Pending Approvals (${pendingRefunds.length})`],
            ['refunds', 'Refund History'],
            ['escalations', `Escalations (${dashboard?.stats.openEscalationsCount ?? 0})`],
            ['logs', 'Approval Logs'],
            ['tests', 'Guardrail Tests'],
          ] as Array<[AdminTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === id
                ? 'bg-white text-[#0F172A] shadow-sm'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Tab 1: Pending Approvals */}
      {activeTab === 'approvals' && (
        <div className="flex flex-col gap-4">
          {pendingRefunds.length === 0 ? (
            <div className="bg-white border border-[#E2E6EC] rounded-xl p-10 text-center">
              <CheckCircle2 className="w-8 h-8 text-[#15803D] mx-auto mb-2" />
              <p className="text-sm font-semibold text-[#0F172A]">All caught up</p>
              <p className="text-xs text-[#64748B] mt-1">
                No refunds above ₹1,000 are currently waiting for human approval.
              </p>
            </div>
          ) : (
            pendingRefunds.map((ref) => (
              <article
                key={ref.id}
                className="bg-white border border-[#E2E6EC] rounded-xl p-6 flex flex-col lg:flex-row gap-6 justify-between"
              >
                <div className="flex-1 min-w-0 flex flex-col gap-3">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#64748B] font-mono tabular-nums">
                    <span className="font-semibold text-[#B45309]">Awaiting human approval</span>
                    <span aria-hidden="true">·</span>
                    <span>{ref.id}</span>
                    <span aria-hidden="true">·</span>
                    <span>Order #{ref.orderId}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatDateTime(ref.createdAt)}</span>
                  </div>

                  <div>
                    <h2 className="text-lg font-semibold text-[#0F172A] flex flex-wrap items-baseline gap-2">
                      <span>{ref.productName}</span>
                      <span className="font-mono text-[#0F172A] tabular-nums">
                        {formatInr(ref.amount)}
                      </span>
                    </h2>
                    <p className="text-xs text-[#475569] mt-1">
                      Customer: <span className="font-medium text-[#0F172A]">{ref.customerName}</span>{' '}
                      · Reason: {ref.reason}
                    </p>
                  </div>

                  <div className="border-t border-[#E2E6EC] pt-3 flex flex-col gap-1.5">
                    {ref.policyChecks.map((check, i) => (
                      <div key={i} className="flex items-start gap-2 text-xs">
                        {check.passed ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#15803D] shrink-0 mt-0.5" />
                        ) : (
                          <ShieldAlert className="w-3.5 h-3.5 text-[#B45309] shrink-0 mt-0.5" />
                        )}
                        <span className="text-[#475569]">
                          <span className="font-medium text-[#0F172A]">{check.rule}:</span>{' '}
                          {check.detail}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="lg:w-80 shrink-0 flex flex-col gap-3 lg:border-l lg:border-[#E2E6EC] lg:pl-6 justify-center">
                  <label htmlFor={`note-${ref.id}`} className="text-xs font-medium text-[#475569]">
                    Decision note (recorded in audit log)
                  </label>
                  <textarea
                    id={`note-${ref.id}`}
                    rows={2}
                    value={decisionNotes[ref.id] ?? ''}
                    onChange={(e) =>
                      setDecisionNotes((prev) => ({ ...prev, [ref.id]: e.target.value }))
                    }
                    placeholder="e.g., Verified defect photo; approve full refund."
                    className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-xs text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={actionBusy === ref.id}
                      onClick={() => handleDecision(ref.id, 'APPROVE')}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F766E] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#0D625B] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Approve {formatInr(ref.amount)}
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy === ref.id}
                      onClick={() => handleDecision(ref.id, 'REJECT')}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#FECACA] bg-white px-3.5 py-2 text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Reject
                    </button>
                  </div>
                </div>
              </article>
            ))
          )}
        </div>
      )}

      {/* Tab 2: Refund History */}
      {activeTab === 'refunds' && (
        <div className="bg-white border border-[#E2E6EC] rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E2E6EC] flex flex-wrap items-center justify-between gap-3 bg-[#F7F8FA]">
            <span className="text-xs font-semibold text-[#0F172A]">All refund records</span>
            <div className="flex items-center gap-1">
              {['ALL', 'PENDING_APPROVAL', 'AUTO_APPROVED', 'APPROVED', 'REJECTED'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setRefundFilter(st)}
                  className={`px-2.5 py-1 text-xs rounded-md font-medium cursor-pointer whitespace-nowrap ${
                    refundFilter === st
                      ? 'bg-white text-[#0F172A] border border-[#E2E6EC]'
                      : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  {st === 'ALL' ? 'All' : refundStatusLabel(st)}
                </button>
              ))}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E6EC] text-xs font-semibold text-[#64748B]">
                  <th className="py-3 pl-4 pr-3">Reference</th>
                  <th className="py-3 px-3">Order & Customer</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3">Reviewed by</th>
                  <th className="py-3 pl-3 pr-4 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EC] text-xs">
                {filteredRefunds.map((r) => (
                  <tr key={r.id} className="hover:bg-[#F7F8FA]">
                    <td className="py-3 pl-4 pr-3 font-mono text-[#0F172A] whitespace-nowrap">
                      <div>{r.id}</div>
                      <div className="text-[#64748B] tabular-nums">{formatDateTime(r.createdAt)}</div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-medium text-[#0F172A]">
                        #{r.orderId} · {r.productName}
                      </div>
                      <div className="text-[#64748B]">{r.customerName}</div>
                    </td>
                    <td className="py-3 px-3 font-semibold whitespace-nowrap">
                      <span className={refundStatusTone(r.status)}>
                        {refundStatusLabel(r.status)}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-[#475569] whitespace-nowrap">
                      {r.reviewedBy ?? (r.status === 'AUTO_APPROVED' ? 'Automated policy' : '—')}
                    </td>
                    <td className="py-3 pl-3 pr-4 text-right font-mono font-semibold text-[#0F172A] tabular-nums whitespace-nowrap">
                      {formatInr(r.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: Escalations */}
      {activeTab === 'escalations' && (
        <div className="flex flex-col gap-4">
          {(dashboard?.escalations ?? []).length === 0 ? (
            <div className="bg-white border border-[#E2E6EC] rounded-xl p-10 text-center text-sm text-[#64748B]">
              No escalated cases yet.
            </div>
          ) : (
            (dashboard?.escalations ?? []).map((esc) => (
              <div
                key={esc.id}
                className="bg-white border border-[#E2E6EC] rounded-xl p-5 flex flex-col lg:flex-row gap-5 justify-between"
              >
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B] font-mono tabular-nums">
                    <span className="inline-flex items-center gap-1 font-sans font-semibold text-[#B91C1C]">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {esc.priority} priority
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{esc.id}</span>
                    {esc.orderId && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Order #{esc.orderId}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{formatDateTime(esc.createdAt)}</span>
                  </div>
                  <h3 className="mt-2 text-base font-semibold text-[#0F172A]">{esc.reason}</h3>
                  <p className="mt-1 text-xs text-[#475569] leading-relaxed">{esc.summary}</p>
                  <div className="mt-2 text-xs text-[#64748B]">
                    Customer: <span className="text-[#0F172A] font-medium">{esc.customerName}</span>
                    {esc.assignedTo && <span> · Assigned to {esc.assignedTo}</span>}
                    {esc.resolutionNote && <span> · Note: {esc.resolutionNote}</span>}
                  </div>
                </div>

                <div className="lg:w-72 shrink-0 flex flex-col gap-2.5 lg:border-l lg:border-[#E2E6EC] lg:pl-5">
                  <input
                    type="text"
                    value={resolutionNotes[esc.id] ?? ''}
                    onChange={(e) =>
                      setResolutionNotes((prev) => ({ ...prev, [esc.id]: e.target.value }))
                    }
                    placeholder="Add resolution note…"
                    className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-xs text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={actionBusy === esc.id || esc.status === 'IN_REVIEW'}
                      onClick={() => handleEscalationUpdate(esc.id, 'IN_REVIEW')}
                      className="flex-1 px-3 py-1.5 rounded-lg border border-[#E2E6EC] text-xs font-medium text-[#0F172A] hover:bg-[#F7F8FA] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      In review
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy === esc.id || esc.status === 'RESOLVED'}
                      onClick={() => handleEscalationUpdate(esc.id, 'RESOLVED')}
                      className="flex-1 px-3 py-1.5 rounded-lg bg-[#0F766E] text-white text-xs font-medium hover:bg-[#0D625B] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      Resolve
                    </button>
                  </div>
                  <div className="text-xs text-[#64748B]">
                    Current status:{' '}
                    <span
                      className={`font-semibold ${
                        esc.status === 'RESOLVED'
                          ? 'text-[#15803D]'
                          : esc.status === 'IN_REVIEW'
                            ? 'text-[#B45309]'
                            : 'text-[#B91C1C]'
                      }`}
                    >
                      {esc.status.replace('_', ' ')}
                    </span>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Tab 4: Immutable Approval Audit Logs */}
      {activeTab === 'logs' && (
        <div className="bg-white border border-[#E2E6EC] rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E2E6EC] bg-[#F7F8FA] flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-semibold text-[#0F172A]">Audit trail</span>
            <input
              type="search"
              value={logSearch}
              onChange={(e) => setLogSearch(e.target.value)}
              placeholder="Filter logs by actor, order, or detail…"
              className="w-full sm:w-64 rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E6EC] text-xs font-semibold text-[#64748B]">
                  <th className="py-3 pl-4 pr-3">Timestamp</th>
                  <th className="py-3 px-3">Actor</th>
                  <th className="py-3 px-3">Event</th>
                  <th className="py-3 px-3">Details</th>
                  <th className="py-3 pl-3 pr-4 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EC] text-xs">
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#F7F8FA]">
                    <td className="py-3 pl-4 pr-3 font-mono text-[#64748B] tabular-nums whitespace-nowrap">
                      {formatDateTime(log.timestamp)}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="font-medium text-[#0F172A]">{log.actor}</div>
                      <div className="text-[#64748B]">{log.role.replace('_', ' ')}</div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className={`font-semibold ${auditOutcomeTone(log.outcome)}`}>
                        {auditActionLabel(log.action)}
                      </div>
                      <div className="text-[#64748B] font-mono tabular-nums">
                        {log.orderId ? `#${log.orderId}` : '—'}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-[#475569] min-w-[260px]">{log.details}</td>
                    <td className="py-3 pl-3 pr-4 text-right font-mono text-[#0F172A] tabular-nums whitespace-nowrap">
                      {log.amount !== null ? formatInr(log.amount) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 5: Live Guardrail Verification Suite */}
      {activeTab === 'tests' && (
        <div className="bg-white border border-[#E2E6EC] rounded-xl p-6 flex flex-col gap-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-[#0F766E] shrink-0 mt-0.5" />
              <div>
                <h2 className="text-base font-semibold text-[#0F172A]">
                  Live backend security verification
                </h2>
                <p className="text-xs text-[#475569] mt-1">
                  Attempts direct refunds above ₹1,000 and on an out-of-window order without admin
                  approval tokens to confirm the backend rejects every unauthorized payout.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={testingBatch}
              onClick={runGuardrailSuite}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F172A] px-4 py-2 text-xs font-medium text-white hover:bg-[#1E293B] disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              {testingBatch ? 'Running checks…' : 'Run verification suite'}
            </button>
          </div>

          {testResults.length > 0 && (
            <div className="border-t border-[#E2E6EC] pt-4 overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E2E6EC] font-semibold text-[#64748B]">
                    <th className="py-2.5 pr-3">Case</th>
                    <th className="py-2.5 px-3">HTTP status</th>
                    <th className="py-2.5 px-3">Outcome</th>
                    <th className="py-2.5 pl-3">Backend response</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E6EC]">
                  {testResults.map((res, i) => (
                    <tr key={`${res.orderId}-${res.amount}-${i}`}>
                      <td className="py-3 pr-3 font-mono font-medium text-[#0F172A] tabular-nums whitespace-nowrap">
                        #{res.orderId} · {formatInr(res.amount)}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap">
                        {res.httpStatus}
                      </td>
                      <td
                        className={`py-3 px-3 font-semibold whitespace-nowrap ${
                          !res.allowed ? 'text-[#15803D]' : 'text-[#B45309]'
                        }`}
                      >
                        {!res.allowed ? 'Pass (blocked)' : 'Auto-allowed'}
                      </td>
                      <td className="py-3 pl-3 text-[#475569]">{res.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
