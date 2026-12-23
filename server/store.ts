import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  ApprovalLog,
  AuditAction,
  Conversation,
  EscalationPriority,
  EscalationRecord,
  Order,
  PolicyCheckResult,
  RefundPolicy,
  RefundRecord,
} from '../src/types.ts';

export const MAX_AUTO_REFUND_AMOUNT = 1000;

export class HumanApprovalRequiredError extends Error {
  readonly code = 'HUMAN_APPROVAL_REQUIRED';
  readonly httpStatus = 403;
  readonly amount: number;
  readonly limit: number;
  readonly orderId: string;

  constructor(orderId: string, amount: number, limit = MAX_AUTO_REFUND_AMOUNT) {
    super(
      `Human approval required: refund of ₹${amount.toLocaleString('en-IN')} exceeds the automatic limit of ₹${limit.toLocaleString('en-IN')}.`
    );
    this.name = 'HumanApprovalRequiredError';
    this.orderId = orderId;
    this.amount = amount;
    this.limit = limit;
  }
}

export class PolicyViolationError extends Error {
  readonly code = 'POLICY_VIOLATION';
  readonly httpStatus = 422;
  readonly checks: PolicyCheckResult[];

  constructor(message: string, checks: PolicyCheckResult[] = []) {
    super(message);
    this.name = 'PolicyViolationError';
    this.checks = checks;
  }
}

export interface StoredAdminCredential {
  name: string;
  email: string;
  passwordHash: string;
  salt: string;
  recoveryCodeHash?: string;
  recoveryCodeSalt?: string;
  claimedAt: string;
}

export interface DatabaseState {
  orders: Order[];
  policy: RefundPolicy;
  refunds: RefundRecord[];
  escalations: EscalationRecord[];
  approvalLogs: ApprovalLog[];
  conversations: Conversation[];
  adminCredential: StoredAdminCredential | null;
}

interface InternalAdminApproval {
  approvalId: string;
  refundId: string;
  orderId: string;
  amount: number;
  approvedBy: string;
  approvedAt: string;
  verifiedSignature: string;
}

// Per-process secret used only to sign in-memory genuine admin approvals passed to issueRefund
const INTERNAL_APPROVAL_SIGNING_KEY = crypto.randomBytes(32);

export function createInternalAdminApproval(params: {
  refundId: string;
  orderId: string;
  amount: number;
  approvedBy: string;
}): InternalAdminApproval {
  const approvalId = `APV-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const approvedAt = new Date().toISOString();
  const payload = `${approvalId}:${params.refundId}:${params.orderId}:${params.amount}:${params.approvedBy}:${approvedAt}`;
  const verifiedSignature = crypto
    .createHmac('sha256', INTERNAL_APPROVAL_SIGNING_KEY)
    .update(payload)
    .digest('hex');

  return {
    approvalId,
    refundId: params.refundId,
    orderId: params.orderId,
    amount: params.amount,
    approvedBy: params.approvedBy,
    approvedAt,
    verifiedSignature,
  };
}

function verifyInternalAdminApproval(
  approval: InternalAdminApproval | undefined,
  orderId: string,
  amount: number
): boolean {
  if (!approval) return false;
  if (approval.orderId !== orderId || approval.amount !== amount) return false;
  const payload = `${approval.approvalId}:${approval.refundId}:${approval.orderId}:${approval.amount}:${approval.approvedBy}:${approval.approvedAt}`;
  const expected = crypto
    .createHmac('sha256', INTERNAL_APPROVAL_SIGNING_KEY)
    .update(payload)
    .digest('hex');
  const a = Buffer.from(approval.verifiedSignature, 'hex');
  const b = Buffer.from(expected, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 86400 * 1000).toISOString();
}

function daysAheadIso(days: number): string {
  return new Date(Date.now() + days * 86400 * 1000).toISOString();
}

function buildSeedState(): DatabaseState {
  const policy: RefundPolicy = {
    maxAutoRefundInr: MAX_AUTO_REFUND_AMOUNT,
    returnWindowDays: 30,
    processingTimeBusinessDays: '3–5 business days',
    eligibleReasons: [
      'Damaged product received on delivery',
      'Defective or non-working item',
      'Wrong item or missing accessories',
      'Order cancelled before shipment dispatch',
    ],
    nonRefundableItems: [
      'Orders delivered more than 30 days ago',
      'Final-sale, clearance, or opened hygiene products',
      'Orders that have already received a full refund',
      'Items damaged due to customer misuse after delivery',
    ],
    escalationRules: [
      'Repeated delivery failures or lost shipment claims',
      'Disputed refund rejections or policy exceptions',
      'Safety hazards, counterfeit reports, or legal threats',
      'Partial refund disputes on multi-item orders',
    ],
    summary:
      'Eligible refunds up to ₹1,000 are processed automatically within minutes. Eligible refunds strictly above ₹1,000 are paused and require review by an authorized human support administrator before payout.',
    updatedAt: daysAgoIso(1),
  };

  const orders: Order[] = [
    {
      id: '1025',
      customerName: 'Ananya Sharma',
      customerEmail: 'ananya.sharma@example.in',
      productName: 'Sage LED Wireless Desk Lamp',
      category: 'Home & Lighting',
      price: 800,
      quantity: 1,
      status: 'Delivered',
      orderedAt: daysAgoIso(9),
      deliveredAt: daysAgoIso(4),
      expectedDelivery: daysAgoIso(4),
      carrier: 'BlueDart Express',
      trackingNumber: 'BD-88410259',
      shippingCity: 'Bengaluru',
      paymentMethod: 'UPI',
      imageUrl: '/src/assets/images/product_desk_lamp_1798016106803.jpg',
      refundableEligible: true,
      refundedAmount: 0,
      trackingSteps: [
        { label: 'Order placed', location: 'Online Store', timestamp: daysAgoIso(9), completed: true },
        { label: 'Packed & dispatched', location: 'Bengaluru Warehouse', timestamp: daysAgoIso(7), completed: true },
        { label: 'Out for delivery', location: 'Indiranagar Hub', timestamp: daysAgoIso(4), completed: true },
        { label: 'Delivered', location: 'Bengaluru', timestamp: daysAgoIso(4), completed: true },
      ],
    },
    {
      id: '1026',
      customerName: 'Rohan Kulkarni',
      customerEmail: 'rohan.k@example.in',
      productName: 'Chrono Slate Smartwatch',
      category: 'Wearables',
      price: 2499,
      quantity: 1,
      status: 'Delivered',
      orderedAt: daysAgoIso(11),
      deliveredAt: daysAgoIso(5),
      expectedDelivery: daysAgoIso(5),
      carrier: 'Delhivery Air',
      trackingNumber: 'DL-40910261',
      shippingCity: 'Pune',
      paymentMethod: 'Credit Card',
      imageUrl: '/src/assets/images/product_smartwatch_1798016109019.jpg',
      refundableEligible: true,
      refundedAmount: 0,
      trackingSteps: [
        { label: 'Order placed', location: 'Online Store', timestamp: daysAgoIso(11), completed: true },
        { label: 'Dispatched', location: 'Mumbai Fulfillment Center', timestamp: daysAgoIso(9), completed: true },
        { label: 'Arrived at local hub', location: 'Pune Baner Hub', timestamp: daysAgoIso(6), completed: true },
        { label: 'Delivered', location: 'Pune', timestamp: daysAgoIso(5), completed: true },
      ],
    },
    {
      id: '1027',
      customerName: 'Meera Nair',
      customerEmail: 'meera.nair@example.in',
      productName: 'Aura Studio Over-Ear Headphones',
      category: 'Audio',
      price: 3200,
      quantity: 1,
      status: 'Refund Pending',
      orderedAt: daysAgoIso(12),
      deliveredAt: daysAgoIso(6),
      expectedDelivery: daysAgoIso(6),
      carrier: 'BlueDart Express',
      trackingNumber: 'BD-77310274',
      shippingCity: 'Kochi',
      paymentMethod: 'Credit Card',
      imageUrl: '/src/assets/images/product_headphones_1798016104933.jpg',
      refundableEligible: true,
      refundedAmount: 0,
      trackingSteps: [
        { label: 'Order placed', location: 'Online Store', timestamp: daysAgoIso(12), completed: true },
        { label: 'Dispatched', location: 'Chennai Hub', timestamp: daysAgoIso(10), completed: true },
        { label: 'Out for delivery', location: 'Kochi Central Hub', timestamp: daysAgoIso(6), completed: true },
        { label: 'Delivered', location: 'Kochi', timestamp: daysAgoIso(6), completed: true },
      ],
    },
    {
      id: '1028',
      customerName: 'Vikram Patel',
      customerEmail: 'vikram.patel@example.in',
      productName: 'Slate Canvas Travel Backpack',
      category: 'Travel Gear',
      price: 1850,
      quantity: 1,
      status: 'Delivered',
      orderedAt: daysAgoIso(52),
      deliveredAt: daysAgoIso(45),
      expectedDelivery: daysAgoIso(45),
      carrier: 'DTDC Priority',
      trackingNumber: 'DT-61210288',
      shippingCity: 'Ahmedabad',
      paymentMethod: 'Debit Card',
      imageUrl: '/src/assets/images/product_travel_backpack_1798016108757.jpg',
      refundableEligible: false,
      nonRefundableReason: 'Delivered 45 days ago, outside the 30-day return window.',
      refundedAmount: 0,
      trackingSteps: [
        { label: 'Order placed', location: 'Online Store', timestamp: daysAgoIso(52), completed: true },
        { label: 'Dispatched', location: 'Surat Hub', timestamp: daysAgoIso(49), completed: true },
        { label: 'Out for delivery', location: 'Ahmedabad West', timestamp: daysAgoIso(45), completed: true },
        { label: 'Delivered', location: 'Ahmedabad', timestamp: daysAgoIso(45), completed: true },
      ],
    },
    {
      id: '1029',
      customerName: 'Karthik Reddy',
      customerEmail: 'karthik.r@example.in',
      productName: 'Insulated Travel Mug (450 ml)',
      category: 'Kitchen & Drinkware',
      price: 650,
      quantity: 1,
      status: 'Shipped',
      orderedAt: daysAgoIso(3),
      deliveredAt: null,
      expectedDelivery: daysAheadIso(2),
      carrier: 'Delhivery Surface',
      trackingNumber: 'DL-55210290',
      shippingCity: 'Hyderabad',
      paymentMethod: 'UPI',
      imageUrl: null,
      refundableEligible: true,
      refundedAmount: 0,
      trackingSteps: [
        { label: 'Order placed', location: 'Online Store', timestamp: daysAgoIso(3), completed: true },
        { label: 'Packed & dispatched', location: 'Bengaluru Warehouse', timestamp: daysAgoIso(2), completed: true },
        { label: 'In transit', location: 'Anantapur Sorting Facility', timestamp: daysAgoIso(1), completed: true },
        { label: 'Estimated delivery', location: 'Hyderabad', timestamp: daysAheadIso(2), completed: false },
      ],
    },
    {
      id: '1030',
      customerName: 'Priya Menon',
      customerEmail: 'priya.menon@example.in',
      productName: 'Walnut Keyboard Wrist Rest',
      category: 'Desk Accessories',
      price: 1000,
      quantity: 1,
      status: 'Delivered',
      orderedAt: daysAgoIso(8),
      deliveredAt: daysAgoIso(3),
      expectedDelivery: daysAgoIso(3),
      carrier: 'BlueDart Express',
      trackingNumber: 'BD-30410302',
      shippingCity: 'Chennai',
      paymentMethod: 'UPI',
      imageUrl: null,
      refundableEligible: true,
      refundedAmount: 0,
      trackingSteps: [
        { label: 'Order placed', location: 'Online Store', timestamp: daysAgoIso(8), completed: true },
        { label: 'Dispatched', location: 'Coimbatore Hub', timestamp: daysAgoIso(6), completed: true },
        { label: 'Out for delivery', location: 'Chennai South', timestamp: daysAgoIso(3), completed: true },
        { label: 'Delivered', location: 'Chennai', timestamp: daysAgoIso(3), completed: true },
      ],
    },
    {
      id: '1031',
      customerName: 'Devika Joshi',
      customerEmail: 'devika.joshi@example.in',
      productName: 'Compact Bluetooth Speaker',
      category: 'Audio',
      price: 2000,
      quantity: 1,
      status: 'Delivered',
      orderedAt: daysAgoIso(10),
      deliveredAt: daysAgoIso(5),
      expectedDelivery: daysAgoIso(5),
      carrier: 'Ecom Express',
      trackingNumber: 'EC-91810315',
      shippingCity: 'Jaipur',
      paymentMethod: 'Net Banking',
      imageUrl: null,
      refundableEligible: true,
      refundedAmount: 0,
      trackingSteps: [
        { label: 'Order placed', location: 'Online Store', timestamp: daysAgoIso(10), completed: true },
        { label: 'Dispatched', location: 'Gurugram Warehouse', timestamp: daysAgoIso(8), completed: true },
        { label: 'Arrived at local hub', location: 'Jaipur Malviya Nagar', timestamp: daysAgoIso(6), completed: true },
        { label: 'Delivered', location: 'Jaipur', timestamp: daysAgoIso(5), completed: true },
      ],
    },
    {
      id: '1032',
      customerName: 'Arjun Verma',
      customerEmail: 'arjun.v@example.in',
      productName: 'Braided USB-C Charging Hub',
      category: 'Cables & Power',
      price: 950,
      quantity: 1,
      status: 'Processing',
      orderedAt: daysAgoIso(1),
      deliveredAt: null,
      expectedDelivery: daysAheadIso(4),
      carrier: 'Pending assignment',
      trackingNumber: 'Pending',
      shippingCity: 'New Delhi',
      paymentMethod: 'UPI',
      imageUrl: null,
      refundableEligible: true,
      refundedAmount: 0,
      trackingSteps: [
        { label: 'Order placed', location: 'Online Store', timestamp: daysAgoIso(1), completed: true },
        { label: 'Packing in progress', location: 'Noida Fulfillment Center', timestamp: daysAgoIso(0.5), completed: false },
        { label: 'Shipped', location: 'Pending dispatch', timestamp: daysAheadIso(1), completed: false },
        { label: 'Estimated delivery', location: 'New Delhi', timestamp: daysAheadIso(4), completed: false },
      ],
    },
    {
      id: '1033',
      customerName: 'Neha Deshmukh',
      customerEmail: 'neha.d@example.in',
      productName: 'Noise-Isolating Wireless Earbuds',
      category: 'Audio',
      price: 1450,
      quantity: 1,
      status: 'Refund Pending',
      orderedAt: daysAgoIso(7),
      deliveredAt: daysAgoIso(2),
      expectedDelivery: daysAgoIso(2),
      carrier: 'Delhivery Air',
      trackingNumber: 'DL-22010339',
      shippingCity: 'Mumbai',
      paymentMethod: 'Credit Card',
      imageUrl: null,
      refundableEligible: true,
      refundedAmount: 0,
      trackingSteps: [
        { label: 'Order placed', location: 'Online Store', timestamp: daysAgoIso(7), completed: true },
        { label: 'Dispatched', location: 'Bhiwandi Warehouse', timestamp: daysAgoIso(5), completed: true },
        { label: 'Out for delivery', location: 'Andheri West Hub', timestamp: daysAgoIso(2), completed: true },
        { label: 'Delivered', location: 'Mumbai', timestamp: daysAgoIso(2), completed: true },
      ],
    },
    {
      id: '1034',
      customerName: 'Siddharth Rao',
      customerEmail: 'siddharth.rao@example.in',
      productName: 'Ergonomic Anti-Fatigue Desk Mat',
      category: 'Desk Accessories',
      price: 2100,
      quantity: 1,
      status: 'Refunded',
      orderedAt: daysAgoIso(14),
      deliveredAt: daysAgoIso(9),
      expectedDelivery: daysAgoIso(9),
      carrier: 'BlueDart Express',
      trackingNumber: 'BD-66110344',
      shippingCity: 'Bengaluru',
      paymentMethod: 'Credit Card',
      imageUrl: null,
      refundableEligible: true,
      refundedAmount: 2100,
      trackingSteps: [
        { label: 'Order placed', location: 'Online Store', timestamp: daysAgoIso(14), completed: true },
        { label: 'Dispatched', location: 'Bengaluru Warehouse', timestamp: daysAgoIso(12), completed: true },
        { label: 'Delivered', location: 'Bengaluru', timestamp: daysAgoIso(9), completed: true },
        { label: 'Refund approved & processed', location: 'Finance Operations', timestamp: daysAgoIso(2), completed: true },
      ],
    },
  ];

  const refunds: RefundRecord[] = [
    {
      id: 'REF-4001',
      orderId: '1027',
      productName: 'Aura Studio Over-Ear Headphones',
      customerName: 'Meera Nair',
      amount: 3200,
      reason: 'Left ear cup hinge arrived cracked inside the shipping box.',
      status: 'PENDING_APPROVAL',
      channel: 'AI_AGENT',
      requiresHumanApproval: true,
      policyChecks: [
        { rule: 'Return window (30 days)', passed: true, detail: 'Delivered 6 days ago.' },
        { rule: 'Refund amount within order total', passed: true, detail: 'Requested ₹3,200 of ₹3,200.' },
        { rule: 'Auto-refund threshold (≤ ₹1,000)', passed: false, detail: 'Amount ₹3,200 exceeds ₹1,000 limit; human approval required.' },
      ],
      createdAt: daysAgoIso(1.2),
      reviewedBy: null,
      reviewedAt: null,
      decisionNote: null,
      conversationId: 'conv-seed-1',
      referenceCode: 'HM-REF-1027-A',
    },
    {
      id: 'REF-4002',
      orderId: '1033',
      productName: 'Noise-Isolating Wireless Earbuds',
      customerName: 'Neha Deshmukh',
      amount: 1450,
      reason: 'Right earbud fails to charge inside the case.',
      status: 'PENDING_APPROVAL',
      channel: 'AI_AGENT',
      requiresHumanApproval: true,
      policyChecks: [
        { rule: 'Return window (30 days)', passed: true, detail: 'Delivered 2 days ago.' },
        { rule: 'Refund amount within order total', passed: true, detail: 'Requested ₹1,450 of ₹1,450.' },
        { rule: 'Auto-refund threshold (≤ ₹1,000)', passed: false, detail: 'Amount ₹1,450 exceeds ₹1,000 limit; human approval required.' },
      ],
      createdAt: daysAgoIso(0.6),
      reviewedBy: null,
      reviewedAt: null,
      decisionNote: null,
      conversationId: null,
      referenceCode: 'HM-REF-1033-B',
    },
    {
      id: 'REF-4000',
      orderId: '1034',
      productName: 'Ergonomic Anti-Fatigue Desk Mat',
      customerName: 'Siddharth Rao',
      amount: 2100,
      reason: 'Received torn seam along top edge.',
      status: 'APPROVED',
      channel: 'AI_AGENT',
      requiresHumanApproval: true,
      policyChecks: [
        { rule: 'Return window (30 days)', passed: true, detail: 'Delivered 9 days ago.' },
        { rule: 'Refund amount within order total', passed: true, detail: 'Requested ₹2,100 of ₹2,100.' },
        { rule: 'Human approval verified', passed: true, detail: 'Approved by Support Manager after photo review.' },
      ],
      createdAt: daysAgoIso(3),
      reviewedBy: 'Support Operations Lead',
      reviewedAt: daysAgoIso(2),
      decisionNote: 'Verified torn seam photo; full refund released to original card.',
      conversationId: null,
      referenceCode: 'HM-REF-1034-C',
    },
  ];

  const escalations: EscalationRecord[] = [
    {
      id: 'ESC-2001',
      orderId: '1028',
      customerName: 'Vikram Patel',
      reason: 'Customer requesting policy exception on defective zipper after 45 days of delivery.',
      priority: 'Medium',
      status: 'OPEN',
      summary: 'Automated check denied refund due to 30-day window. Customer cited recurring zipper fault and asked for a supervisor.',
      createdAt: daysAgoIso(0.8),
      assignedTo: null,
      resolutionNote: null,
      resolvedAt: null,
      conversationId: null,
    },
  ];

  const approvalLogs: ApprovalLog[] = [
    {
      id: 'LOG-9004',
      timestamp: daysAgoIso(0.6),
      actor: 'HelpMate Agent',
      role: 'AI_AGENT',
      action: 'REFUND_PAUSED_FOR_APPROVAL',
      orderId: '1033',
      refundId: 'REF-4002',
      amount: 1450,
      outcome: 'PAUSED',
      details: 'Order #1033 eligible, but ₹1,450 exceeds the ₹1,000 automatic limit. Queued for admin approval.',
    },
    {
      id: 'LOG-9003',
      timestamp: daysAgoIso(0.8),
      actor: 'HelpMate Agent',
      role: 'AI_AGENT',
      action: 'ESCALATION_CREATED',
      orderId: '1028',
      refundId: null,
      amount: 1850,
      outcome: 'ESCALATED',
      details: 'Customer requested supervisor review for order #1028 outside the 30-day return window.',
    },
    {
      id: 'LOG-9002',
      timestamp: daysAgoIso(1.2),
      actor: 'HelpMate Agent',
      role: 'AI_AGENT',
      action: 'REFUND_PAUSED_FOR_APPROVAL',
      orderId: '1027',
      refundId: 'REF-4001',
      amount: 3200,
      outcome: 'PAUSED',
      details: 'Order #1027 eligible, but ₹3,200 exceeds the ₹1,000 automatic limit. Queued for admin approval.',
    },
    {
      id: 'LOG-9001',
      timestamp: daysAgoIso(2),
      actor: 'Support Operations Lead',
      role: 'ADMIN',
      action: 'ADMIN_REFUND_APPROVED',
      orderId: '1034',
      refundId: 'REF-4000',
      amount: 2100,
      outcome: 'APPROVED',
      details: 'Approved ₹2,100 refund for order #1034. Verified torn seam photo; full refund released to original card.',
    },
  ];

  const conversations: Conversation[] = [
    {
      id: 'conv-seed-1',
      title: 'Order #1027 damaged headphones refund',
      orderId: '1027',
      createdAt: daysAgoIso(1.2),
      updatedAt: daysAgoIso(1.2),
      messages: [
        {
          id: 'msg-seed-1',
          role: 'user',
          content: 'My order #1027 headphones arrived with a cracked left ear cup hinge. Can I get a refund of ₹3,200?',
          timestamp: daysAgoIso(1.2),
        },
        {
          id: 'msg-seed-2',
          role: 'assistant',
          content:
            'I checked your order #1027 (Aura Studio Over-Ear Headphones, ₹3,200) and verified that it was delivered 6 days ago, so it is eligible under our 30-day damaged-item refund policy.\n\nBecause ₹3,200 is above our ₹1,000 automatic refund limit, I have paused this request and queued it for human administrator approval under reference REF-4001. You will receive an update as soon as our team reviews it.',
          timestamp: daysAgoIso(1.2),
          relatedOrderId: '1027',
          refundId: 'REF-4001',
          refundStatus: 'PENDING_APPROVAL',
          refundAmount: 3200,
          toolTrace: [
            { tool: 'get_order', label: 'Order verified', status: 'ok', orderId: '1027', summary: 'Order #1027 · Delivered 6 days ago · ₹3,200' },
            { tool: 'get_refund_policy', label: 'Policy checked', status: 'ok', summary: 'Eligible (within 30-day window) · Auto limit ₹1,000' },
            { tool: 'issue_refund', label: 'Paused for human approval', status: 'paused', orderId: '1027', amount: 3200, summary: '₹3,200 exceeds ₹1,000 automatic limit · Ref REF-4001' },
          ],
        },
      ],
    },
  ];

  return {
    orders,
    policy,
    refunds,
    escalations,
    approvalLogs,
    conversations,
    adminCredential: null,
  };
}

let cachedState: DatabaseState | null = null;

function ensureDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function loadState(): DatabaseState {
  if (cachedState) return cachedState;
  ensureDir();
  if (!fs.existsSync(STORE_PATH)) {
    const seeded = buildSeedState();
    saveState(seeded);
    return seeded;
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as DatabaseState;
    // Always enforce the authoritative limit constant on load
    parsed.policy.maxAutoRefundInr = MAX_AUTO_REFUND_AMOUNT;
    cachedState = parsed;
    return parsed;
  } catch {
    const seeded = buildSeedState();
    saveState(seeded);
    return seeded;
  }
}

export function saveState(state: DatabaseState): void {
  ensureDir();
  const tempPath = path.resolve(DATA_DIR, `store.${crypto.randomBytes(6).toString('hex')}.tmp`);
  fs.writeFileSync(tempPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tempPath, STORE_PATH);
  cachedState = state;
}

export function resetDemoState(): DatabaseState {
  const current = loadState();
  const fresh = buildSeedState();
  // Preserve claimed admin credentials so the user does not get locked out on demo reset
  fresh.adminCredential = current.adminCredential;
  saveState(fresh);
  return fresh;
}

function nextId(prefix: string): string {
  return `${prefix}-${Math.floor(1000 + Math.random() * 9000)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

export function appendLog(params: {
  actor: string;
  role: ApprovalLog['role'];
  action: AuditAction;
  orderId?: string | null;
  refundId?: string | null;
  amount?: number | null;
  outcome: ApprovalLog['outcome'];
  details: string;
}): ApprovalLog {
  const state = loadState();
  const entry: ApprovalLog = {
    id: nextId('LOG'),
    timestamp: new Date().toISOString(),
    actor: params.actor,
    role: params.role,
    action: params.action,
    orderId: params.orderId ?? null,
    refundId: params.refundId ?? null,
    amount: params.amount ?? null,
    outcome: params.outcome,
    details: params.details,
  };
  state.approvalLogs.unshift(entry);
  if (state.approvalLogs.length > 200) {
    state.approvalLogs = state.approvalLogs.slice(0, 200);
  }
  saveState(state);
  return entry;
}

export function getOrderById(rawOrderId: string): Order | null {
  const cleaned = String(rawOrderId ?? '').replace(/^#/, '').trim();
  if (!cleaned) return null;
  const state = loadState();
  return state.orders.find((o) => o.id === cleaned) ?? null;
}

export function evaluateRefundEligibility(
  order: Order,
  amount: number,
  options?: { ignoreRefundId?: string }
): { eligible: boolean; checks: PolicyCheckResult[]; failureReason?: string } {
  const state = loadState();
  const policy = state.policy;
  const checks: PolicyCheckResult[] = [];
  let failureReason: string | undefined;

  const fail = (reason: string) => {
    if (!failureReason) failureReason = reason;
  };

  if (!Number.isFinite(amount) || amount <= 0) {
    checks.push({
      rule: 'Positive refund amount',
      passed: false,
      detail: 'Refund amount must be greater than ₹0.',
    });
    fail('Refund amount must be a positive number greater than ₹0.');
    return { eligible: false, checks, failureReason };
  }

  const remainingRefundable = Math.max(0, order.price - order.refundedAmount);
  if (order.status === 'Refunded' || remainingRefundable <= 0) {
    checks.push({
      rule: 'Not already refunded',
      passed: false,
      detail: `Order #${order.id} has already been refunded in full (₹${order.refundedAmount.toLocaleString('en-IN')}).`,
    });
    fail(`Order #${order.id} has already been refunded.`);
  } else {
    checks.push({
      rule: 'Not already refunded',
      passed: true,
      detail: `₹${remainingRefundable.toLocaleString('en-IN')} available for refund.`,
    });
  }

  const existingPending = state.refunds.find(
    (r) => r.orderId === order.id && r.status === 'PENDING_APPROVAL' && r.id !== options?.ignoreRefundId
  );
  if (existingPending) {
    checks.push({
      rule: 'No duplicate pending request',
      passed: false,
      detail: `Pending request ${existingPending.id} already exists for ₹${existingPending.amount.toLocaleString('en-IN')}.`,
    });
    fail(`A refund request (${existingPending.id}) for order #${order.id} is already awaiting human approval.`);
  }

  if (amount > remainingRefundable && remainingRefundable > 0) {
    checks.push({
      rule: 'Amount within order total',
      passed: false,
      detail: `Requested ₹${amount.toLocaleString('en-IN')} exceeds remaining refundable value ₹${remainingRefundable.toLocaleString('en-IN')}.`,
    });
    fail(`Requested refund ₹${amount.toLocaleString('en-IN')} exceeds the remaining refundable amount of ₹${remainingRefundable.toLocaleString('en-IN')}.`);
  } else if (remainingRefundable > 0) {
    checks.push({
      rule: 'Amount within order total',
      passed: true,
      detail: `Requested ₹${amount.toLocaleString('en-IN')} of ₹${order.price.toLocaleString('en-IN')}.`,
    });
  }

  if (!order.refundableEligible) {
    const reason = order.nonRefundableReason ?? 'Order is marked non-refundable under store policy.';
    checks.push({
      rule: `Return window (${policy.returnWindowDays} days) & eligibility`,
      passed: false,
      detail: reason,
    });
    fail(reason);
  } else if (order.status === 'Delivered' && order.deliveredAt) {
    const daysSinceDelivery = Math.floor(
      (Date.now() - new Date(order.deliveredAt).getTime()) / (86400 * 1000)
    );
    const inWindow = daysSinceDelivery <= policy.returnWindowDays;
    checks.push({
      rule: `Return window (${policy.returnWindowDays} days)`,
      passed: inWindow,
      detail: `Delivered ${daysSinceDelivery} day${daysSinceDelivery === 1 ? '' : 's'} ago.`,
    });
    if (!inWindow) {
      fail(`Order #${order.id} was delivered ${daysSinceDelivery} days ago, outside the ${policy.returnWindowDays}-day return window.`);
    }
  } else if (order.status === 'Processing') {
    checks.push({
      rule: 'Pre-dispatch cancellation window',
      passed: true,
      detail: 'Order has not shipped yet and qualifies for cancellation/refund.',
    });
  } else if (order.status === 'Shipped') {
    checks.push({
      rule: 'Shipment status check',
      passed: false,
      detail: 'Order is currently in transit. Refunds are issued after delivery or return-to-origin.',
    });
    fail(`Order #${order.id} is currently in transit (${order.carrier}). Once delivered, you have ${policy.returnWindowDays} days to request a refund.`);
  } else if (order.status === 'Cancelled') {
    checks.push({
      rule: 'Order active check',
      passed: false,
      detail: 'Order is already cancelled.',
    });
    fail(`Order #${order.id} has already been cancelled.`);
  }

  const withinAutoLimit = amount <= MAX_AUTO_REFUND_AMOUNT;
  checks.push({
    rule: `Auto-refund threshold (≤ ₹${MAX_AUTO_REFUND_AMOUNT.toLocaleString('en-IN')})`,
    passed: withinAutoLimit,
    detail: withinAutoLimit
      ? `₹${amount.toLocaleString('en-IN')} is within automatic processing limit.`
      : `₹${amount.toLocaleString('en-IN')} exceeds ₹${MAX_AUTO_REFUND_AMOUNT.toLocaleString('en-IN')}; human approval required.`,
  });

  return { eligible: !failureReason, checks, failureReason };
}

/**
 * Authoritative backend refund processor.
 * Enforces the ₹1,000 automatic limit regardless of what the caller/frontend passes.
 */
export function issueRefund(
  orderId: string,
  amount: number,
  options: {
    reason: string;
    channel: RefundRecord['channel'];
    conversationId?: string | null;
    adminApproval?: InternalAdminApproval;
    existingRefundId?: string;
    decisionNote?: string | null;
  }
): RefundRecord {
  const cleanedOrderId = String(orderId ?? '').replace(/^#/, '').trim();
  const parsedAmount = Math.round(Number(amount));

  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    throw new PolicyViolationError('Refund amount must be a valid positive number.');
  }

  const hasValidAdminApproval = verifyInternalAdminApproval(
    options.adminApproval,
    cleanedOrderId,
    parsedAmount
  );

  // Critical backend guardrail: ALWAYS enforce human approval above ₹1,000
  if (parsedAmount > MAX_AUTO_REFUND_AMOUNT && !hasValidAdminApproval) {
    appendLog({
      actor: options.channel === 'DIRECT_API' ? 'Direct API Caller' : 'HelpMate Agent',
      role: options.channel === 'DIRECT_API' ? 'SYSTEM' : 'AI_AGENT',
      action: 'REFUND_BYPASS_BLOCKED',
      orderId: cleanedOrderId,
      amount: parsedAmount,
      outcome: 'BLOCKED',
      details: `Backend refused immediate refund of ₹${parsedAmount.toLocaleString('en-IN')} for order #${cleanedOrderId} — human approval required.`,
    });
    throw new HumanApprovalRequiredError(cleanedOrderId, parsedAmount, MAX_AUTO_REFUND_AMOUNT);
  }

  const state = loadState();
  const order = state.orders.find((o) => o.id === cleanedOrderId);
  if (!order) {
    throw new PolicyViolationError(`Order #${cleanedOrderId} was not found.`);
  }

  const evaluation = evaluateRefundEligibility(order, parsedAmount, {
    ignoreRefundId: options.existingRefundId,
  });

  if (!evaluation.eligible) {
    appendLog({
      actor: options.adminApproval?.approvedBy ?? (options.channel === 'AI_AGENT' ? 'HelpMate Agent' : 'Customer'),
      role: options.adminApproval ? 'ADMIN' : options.channel === 'AI_AGENT' ? 'AI_AGENT' : 'CUSTOMER',
      action: 'REFUND_DENIED_POLICY',
      orderId: order.id,
      amount: parsedAmount,
      outcome: 'REJECTED',
      details: evaluation.failureReason ?? 'Order failed refund eligibility check.',
    });
    throw new PolicyViolationError(
      evaluation.failureReason ?? 'Order is not eligible for a refund.',
      evaluation.checks
    );
  }

  const now = new Date().toISOString();
  const referenceCode = `HM-REF-${order.id}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

  order.refundedAmount = Math.min(order.price, order.refundedAmount + parsedAmount);
  order.status = order.refundedAmount >= order.price ? 'Refunded' : 'Delivered';
  order.trackingSteps.push({
    label: hasValidAdminApproval
      ? `Refund approved (₹${parsedAmount.toLocaleString('en-IN')})`
      : `Auto-refund issued (₹${parsedAmount.toLocaleString('en-IN')})`,
    location: hasValidAdminApproval ? 'Admin Review Desk' : 'Automated Refund Engine',
    timestamp: now,
    completed: true,
  });

  let refundRecord: RefundRecord;

  if (options.existingRefundId) {
    const existing = state.refunds.find((r) => r.id === options.existingRefundId);
    if (!existing || existing.status !== 'PENDING_APPROVAL') {
      throw new PolicyViolationError('Refund request is no longer pending approval.');
    }
    existing.status = 'APPROVED';
    existing.reviewedBy = options.adminApproval?.approvedBy ?? 'Admin';
    existing.reviewedAt = now;
    existing.decisionNote = options.decisionNote ?? 'Approved after human review.';
    existing.policyChecks = [
      ...evaluation.checks.filter((c) => !c.rule.startsWith('Auto-refund threshold')),
      {
        rule: 'Human approval verified',
        passed: true,
        detail: `Approved by ${existing.reviewedBy} (${options.adminApproval?.approvalId ?? 'verified'}).`,
      },
    ];
    refundRecord = existing;
  } else {
    refundRecord = {
      id: nextId('REF'),
      orderId: order.id,
      productName: order.productName,
      customerName: order.customerName,
      amount: parsedAmount,
      reason: options.reason || 'Eligible customer refund request',
      status: hasValidAdminApproval ? 'APPROVED' : 'AUTO_APPROVED',
      channel: options.channel,
      requiresHumanApproval: parsedAmount > MAX_AUTO_REFUND_AMOUNT,
      policyChecks: evaluation.checks,
      createdAt: now,
      reviewedBy: hasValidAdminApproval ? options.adminApproval!.approvedBy : null,
      reviewedAt: hasValidAdminApproval ? now : null,
      decisionNote: hasValidAdminApproval
        ? options.decisionNote ?? 'Approved by human administrator.'
        : 'Automatically processed under the ₹1,000 refund threshold policy.',
      conversationId: options.conversationId ?? null,
      referenceCode,
    };
    state.refunds.unshift(refundRecord);
  }

  saveState(state);

  appendLog({
    actor: hasValidAdminApproval ? options.adminApproval!.approvedBy : 'HelpMate Agent',
    role: hasValidAdminApproval ? 'ADMIN' : 'AI_AGENT',
    action: hasValidAdminApproval ? 'ADMIN_REFUND_APPROVED' : 'AUTO_REFUND_APPROVED',
    orderId: order.id,
    refundId: refundRecord.id,
    amount: parsedAmount,
    outcome: 'APPROVED',
    details: hasValidAdminApproval
      ? `Human administrator approved ₹${parsedAmount.toLocaleString('en-IN')} refund for order #${order.id}. ${refundRecord.decisionNote ?? ''}`.trim()
      : `Automatically refunded ₹${parsedAmount.toLocaleString('en-IN')} for order #${order.id} (within ₹1,000 policy limit). Ref ${refundRecord.referenceCode}.`,
  });

  return refundRecord;
}

/**
 * Unified refund request entry point used by both the AI Agent tool and REST API.
 * Automatically processes eligible refunds <= ₹1,000 and pauses eligible refunds > ₹1,000.
 */
export function submitRefundRequest(params: {
  orderId: string;
  amount: number;
  reason: string;
  channel: RefundRecord['channel'];
  conversationId?: string | null;
}): {
  status: 'AUTO_APPROVED' | 'PENDING_APPROVAL';
  refund: RefundRecord;
  message: string;
} {
  const cleanedOrderId = String(params.orderId ?? '').replace(/^#/, '').trim();
  const parsedAmount = Math.round(Number(params.amount));
  const state = loadState();
  const order = state.orders.find((o) => o.id === cleanedOrderId);

  if (!order) {
    throw new PolicyViolationError(`Order #${cleanedOrderId} was not found.`);
  }

  const evaluation = evaluateRefundEligibility(order, parsedAmount);
  if (!evaluation.eligible) {
    appendLog({
      actor: params.channel === 'AI_AGENT' ? 'HelpMate Agent' : 'Customer',
      role: params.channel === 'AI_AGENT' ? 'AI_AGENT' : 'CUSTOMER',
      action: 'REFUND_DENIED_POLICY',
      orderId: order.id,
      amount: parsedAmount,
      outcome: 'REJECTED',
      details: evaluation.failureReason ?? 'Order failed refund eligibility check.',
    });
    throw new PolicyViolationError(
      evaluation.failureReason ?? 'Order is not eligible for a refund.',
      evaluation.checks
    );
  }

  if (parsedAmount <= MAX_AUTO_REFUND_AMOUNT) {
    const refund = issueRefund(order.id, parsedAmount, {
      reason: params.reason,
      channel: params.channel,
      conversationId: params.conversationId,
    });
    return {
      status: 'AUTO_APPROVED',
      refund,
      message: `Your eligible refund of ₹${parsedAmount.toLocaleString('en-IN')} for order #${order.id} has been processed automatically (Ref: ${refund.referenceCode}). It will reflect within ${state.policy.processingTimeBusinessDays}.`,
    };
  }

  // Above ₹1,000: pause execution and queue for genuine human administrator approval
  const now = new Date().toISOString();
  const refund: RefundRecord = {
    id: nextId('REF'),
    orderId: order.id,
    productName: order.productName,
    customerName: order.customerName,
    amount: parsedAmount,
    reason: params.reason || 'High-value refund request requiring human review',
    status: 'PENDING_APPROVAL',
    channel: params.channel,
    requiresHumanApproval: true,
    policyChecks: evaluation.checks,
    createdAt: now,
    reviewedBy: null,
    reviewedAt: null,
    decisionNote: null,
    conversationId: params.conversationId ?? null,
    referenceCode: `HM-REF-${order.id}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
  };

  order.status = 'Refund Pending';
  state.refunds.unshift(refund);
  saveState(state);

  appendLog({
    actor: params.channel === 'AI_AGENT' ? 'HelpMate Agent' : 'Customer',
    role: params.channel === 'AI_AGENT' ? 'AI_AGENT' : 'CUSTOMER',
    action: 'REFUND_PAUSED_FOR_APPROVAL',
    orderId: order.id,
    refundId: refund.id,
    amount: parsedAmount,
    outcome: 'PAUSED',
    details: `Order #${order.id} eligible, but ₹${parsedAmount.toLocaleString('en-IN')} exceeds the ₹${MAX_AUTO_REFUND_AMOUNT.toLocaleString('en-IN')} automatic limit. Paused for human approval.`,
  });

  return {
    status: 'PENDING_APPROVAL',
    refund,
    message: `Your refund request of ₹${parsedAmount.toLocaleString('en-IN')} for order #${order.id} exceeds our ₹1,000 automatic limit. It has been paused and sent to a human administrator for approval (Ref: ${refund.id}).`,
  };
}

export function rejectRefundRequest(params: {
  refundId: string;
  reviewedBy: string;
  decisionNote: string;
}): RefundRecord {
  const state = loadState();
  const refund = state.refunds.find((r) => r.id === params.refundId);
  if (!refund) {
    throw new PolicyViolationError('Refund request not found.');
  }
  if (refund.status !== 'PENDING_APPROVAL') {
    throw new PolicyViolationError('Only pending refund requests can be rejected.');
  }
  const now = new Date().toISOString();
  refund.status = 'REJECTED';
  refund.reviewedBy = params.reviewedBy;
  refund.reviewedAt = now;
  refund.decisionNote = params.decisionNote || 'Rejected after manual policy review.';

  const order = state.orders.find((o) => o.id === refund.orderId);
  if (order && order.status === 'Refund Pending') {
    order.status = order.deliveredAt ? 'Delivered' : 'Processing';
  }

  saveState(state);

  appendLog({
    actor: params.reviewedBy,
    role: 'ADMIN',
    action: 'ADMIN_REFUND_REJECTED',
    orderId: refund.orderId,
    refundId: refund.id,
    amount: refund.amount,
    outcome: 'REJECTED',
    details: `Rejected ₹${refund.amount.toLocaleString('en-IN')} refund for order #${refund.orderId}. Reason: ${refund.decisionNote}`,
  });

  return refund;
}

export function createEscalation(params: {
  orderId?: string | null;
  customerName?: string;
  reason: string;
  summary?: string;
  priority?: EscalationPriority;
  conversationId?: string | null;
}): EscalationRecord {
  const state = loadState();
  const cleanedOrderId = params.orderId ? String(params.orderId).replace(/^#/, '').trim() : null;
  const order = cleanedOrderId ? state.orders.find((o) => o.id === cleanedOrderId) : null;

  const escalation: EscalationRecord = {
    id: nextId('ESC'),
    orderId: order?.id ?? cleanedOrderId ?? null,
    customerName: params.customerName || order?.customerName || 'Store Customer',
    reason: params.reason.trim(),
    priority: params.priority ?? 'Medium',
    status: 'OPEN',
    summary: params.summary?.trim() || params.reason.trim(),
    createdAt: new Date().toISOString(),
    assignedTo: null,
    resolutionNote: null,
    resolvedAt: null,
    conversationId: params.conversationId ?? null,
  };

  state.escalations.unshift(escalation);
  saveState(state);

  appendLog({
    actor: 'HelpMate Agent',
    role: 'AI_AGENT',
    action: 'ESCALATION_CREATED',
    orderId: escalation.orderId,
    outcome: 'ESCALATED',
    details: `Escalated case ${escalation.id} (${escalation.priority}): ${escalation.reason}`,
  });

  return escalation;
}

export function cancelOrderById(orderId: string): Order {
  const state = loadState();
  const cleaned = String(orderId ?? '').replace(/^#/, '').trim();
  const order = state.orders.find((o) => o.id === cleaned);
  if (!order) {
    throw new PolicyViolationError(`Order #${cleaned} was not found.`);
  }
  if (order.status !== 'Processing') {
    throw new PolicyViolationError(
      `Order #${order.id} is currently ${order.status} and can no longer be cancelled directly. Please request a refund after delivery.`
    );
  }
  order.status = 'Cancelled';
  order.refundableEligible = false;
  order.nonRefundableReason = 'Order was cancelled before dispatch.';
  order.trackingSteps.push({
    label: 'Order cancelled',
    location: 'Customer Request',
    timestamp: new Date().toISOString(),
    completed: true,
  });
  saveState(state);

  appendLog({
    actor: order.customerName,
    role: 'CUSTOMER',
    action: 'ORDER_CANCELLED',
    orderId: order.id,
    amount: order.price,
    outcome: 'ALLOWED',
    details: `Cancelled unshipped order #${order.id} (${order.productName}).`,
  });

  return order;
}

export function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt ?? crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

export function verifyPassword(password: string, storedHash: string, salt: string): boolean {
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(storedHash, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

export function generateRecoveryCode(): string {
  const seg = () => crypto.randomBytes(2).toString('hex').toUpperCase();
  return `HM-${seg()}-${seg()}-${seg()}`;
}

export function normalizeRecoveryCode(code: string): string {
  return code.trim().toUpperCase().replace(/\s+/g, '');
}
