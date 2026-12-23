export function formatInr(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `₹${safe.toLocaleString('en-IN')}`;
}

export function formatShortDate(iso: string | null): string {
  if (!iso) return 'Pending';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function refundStatusLabel(status: string): string {
  switch (status) {
    case 'AUTO_APPROVED':
      return 'Auto-approved';
    case 'PENDING_APPROVAL':
      return 'Awaiting human approval';
    case 'APPROVED':
      return 'Approved by admin';
    case 'REJECTED':
      return 'Rejected';
    default:
      return status;
  }
}

export function refundStatusTone(status: string): string {
  switch (status) {
    case 'AUTO_APPROVED':
    case 'APPROVED':
      return 'text-[#15803D]';
    case 'PENDING_APPROVAL':
      return 'text-[#B45309]';
    case 'REJECTED':
      return 'text-[#B91C1C]';
    default:
      return 'text-[#475569]';
  }
}

export function orderStatusTone(status: string): string {
  switch (status) {
    case 'Delivered':
    case 'Refunded':
      return 'text-[#15803D]';
    case 'Refund Pending':
    case 'Shipped':
      return 'text-[#B45309]';
    case 'Cancelled':
      return 'text-[#B91C1C]';
    default:
      return 'text-[#475569]';
  }
}

export function auditActionLabel(action: string): string {
  switch (action) {
    case 'ORDER_LOOKUP':
      return 'Order lookup';
    case 'POLICY_CHECK':
      return 'Policy check';
    case 'AUTO_REFUND_APPROVED':
      return 'Auto-refund issued';
    case 'REFUND_PAUSED_FOR_APPROVAL':
      return 'Paused for approval';
    case 'ADMIN_REFUND_APPROVED':
      return 'Admin approved refund';
    case 'ADMIN_REFUND_REJECTED':
      return 'Admin rejected refund';
    case 'REFUND_BYPASS_BLOCKED':
      return 'Bypass blocked (403)';
    case 'REFUND_DENIED_POLICY':
      return 'Denied by policy';
    case 'ORDER_CANCELLED':
      return 'Order cancelled';
    case 'ESCALATION_CREATED':
      return 'Case escalated';
    case 'ESCALATION_UPDATED':
      return 'Escalation updated';
    case 'ADMIN_CONFIGURED':
      return 'Admin setup';
    case 'ADMIN_LOGIN':
      return 'Admin sign-in';
    case 'ADMIN_PASSWORD_RESET':
      return 'Admin password reset';
    default:
      return action;
  }
}

export function auditOutcomeTone(outcome: string): string {
  switch (outcome) {
    case 'APPROVED':
    case 'ALLOWED':
      return 'text-[#15803D]';
    case 'PAUSED':
      return 'text-[#B45309]';
    case 'BLOCKED':
    case 'REJECTED':
    case 'ESCALATED':
      return 'text-[#B91C1C]';
    default:
      return 'text-[#475569]';
  }
}
