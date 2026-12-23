export type OrderStatus =
  | 'Processing'
  | 'Shipped'
  | 'Delivered'
  | 'Cancelled'
  | 'Refund Pending'
  | 'Refunded';

export type RefundStatus =
  | 'AUTO_APPROVED'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED';

export type EscalationStatus = 'OPEN' | 'IN_REVIEW' | 'RESOLVED';

export type EscalationPriority = 'Low' | 'Medium' | 'High';

export interface TrackingStep {
  label: string;
  location: string;
  timestamp: string;
  completed: boolean;
}

export interface Order {
  id: string;
  customerName: string;
  customerEmail: string;
  productName: string;
  category: string;
  price: number;
  quantity: number;
  status: OrderStatus;
  orderedAt: string;
  deliveredAt: string | null;
  expectedDelivery: string;
  carrier: string;
  trackingNumber: string;
  shippingCity: string;
  paymentMethod: string;
  imageUrl: string | null;
  refundableEligible: boolean;
  nonRefundableReason?: string;
  refundedAmount: number;
  trackingSteps: TrackingStep[];
}

export interface RefundPolicy {
  maxAutoRefundInr: number;
  returnWindowDays: number;
  processingTimeBusinessDays: string;
  eligibleReasons: string[];
  nonRefundableItems: string[];
  escalationRules: string[];
  summary: string;
  updatedAt: string;
}

export interface PolicyCheckResult {
  rule: string;
  passed: boolean;
  detail: string;
}

export interface RefundRecord {
  id: string;
  orderId: string;
  productName: string;
  customerName: string;
  amount: number;
  reason: string;
  status: RefundStatus;
  channel: 'AI_AGENT' | 'CUSTOMER_FORM' | 'DIRECT_API';
  requiresHumanApproval: boolean;
  policyChecks: PolicyCheckResult[];
  createdAt: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  decisionNote: string | null;
  conversationId: string | null;
  referenceCode: string;
}

export interface EscalationRecord {
  id: string;
  orderId: string | null;
  customerName: string;
  reason: string;
  priority: EscalationPriority;
  status: EscalationStatus;
  summary: string;
  createdAt: string;
  assignedTo: string | null;
  resolutionNote: string | null;
  resolvedAt: string | null;
  conversationId: string | null;
}

export type AuditAction =
  | 'ORDER_LOOKUP'
  | 'POLICY_CHECK'
  | 'AUTO_REFUND_APPROVED'
  | 'REFUND_PAUSED_FOR_APPROVAL'
  | 'ADMIN_REFUND_APPROVED'
  | 'ADMIN_REFUND_REJECTED'
  | 'REFUND_BYPASS_BLOCKED'
  | 'REFUND_DENIED_POLICY'
  | 'ORDER_CANCELLED'
  | 'ESCALATION_CREATED'
  | 'ESCALATION_UPDATED'
  | 'ADMIN_CONFIGURED'
  | 'ADMIN_LOGIN'
  | 'ADMIN_PASSWORD_RESET';

export interface ApprovalLog {
  id: string;
  timestamp: string;
  actor: string;
  role: 'AI_AGENT' | 'ADMIN' | 'CUSTOMER' | 'SYSTEM';
  action: AuditAction;
  orderId: string | null;
  refundId: string | null;
  amount: number | null;
  outcome: 'ALLOWED' | 'PAUSED' | 'BLOCKED' | 'APPROVED' | 'REJECTED' | 'ESCALATED';
  details: string;
}

export interface ToolTraceStep {
  tool: 'get_order' | 'get_refund_policy' | 'issue_refund' | 'escalate';
  label: string;
  status: 'ok' | 'paused' | 'blocked' | 'escalated';
  summary: string;
  orderId?: string;
  amount?: number;
  data?: Record<string, unknown>;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  toolTrace?: ToolTraceStep[];
  relatedOrderId?: string | null;
  refundStatus?: RefundStatus | null;
  refundId?: string | null;
  refundAmount?: number | null;
  escalationId?: string | null;
  error?: boolean;
}

export interface Conversation {
  id: string;
  title: string;
  orderId: string | null;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export interface AdminAuthStatus {
  configured: boolean;
  source: 'env' | 'claimed' | 'none';
  hasRecoveryCode?: boolean;
  authenticated: boolean;
  admin: {
    name: string;
    email: string;
  } | null;
}

export interface AdminDashboardData {
  stats: {
    pendingApprovalsCount: number;
    pendingApprovalsTotal: number;
    autoRefundedCount: number;
    autoRefundedTotal: number;
    approvedRefundsCount: number;
    approvedRefundsTotal: number;
    rejectedRefundsCount: number;
    openEscalationsCount: number;
    blockedBypassCount: number;
    totalOrdersCount: number;
  };
  policy: RefundPolicy;
  orders: Order[];
  refunds: RefundRecord[];
  escalations: EscalationRecord[];
  approvalLogs: ApprovalLog[];
}

export interface DirectTestResult {
  orderId: string;
  amount: number;
  httpStatus: number;
  allowed: boolean;
  outcome: 'AUTO_PROCESSED' | 'BLOCKED_HUMAN_APPROVAL_REQUIRED' | 'DENIED_POLICY';
  message: string;
  referenceCode?: string;
  checkedAt: string;
}
