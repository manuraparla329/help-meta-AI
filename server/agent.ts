import { GoogleGenAI } from '@google/genai';
import type { ChatMessage, EscalationPriority, RefundStatus, ToolTraceStep } from '../src/types.ts';
import {
  MAX_AUTO_REFUND_AMOUNT,
  PolicyViolationError,
  appendLog,
  createEscalation,
  evaluateRefundEligibility,
  getOrderById,
  loadState,
  submitRefundRequest,
} from './store.ts';

const MODEL = 'gemini-helium';

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add your API key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const SYSTEM_INSTRUCTION = `You are HelpMate AI, a calm, clear, and trustworthy customer support agent for an online shopping platform.
Prices and refunds are strictly in Indian Rupees (₹).

You have four backend tools. Always use them before making claims about an order, refund policy, refund processing, or escalation:
1. get_order(id): Look up an order's details, delivery status, tracking timeline, return eligibility, and already-refunded amount.
2. get_refund_policy(): Retrieve the store's refund policy rules, including the ₹1,000 automatic refund threshold and 30-day window.
3. issue_refund(id, amount, reason): Submit a refund request through the backend engine. The backend strictly enforces the rules:
   - Eligible refunds of ₹1,000 or less are processed automatically.
   - Eligible refunds strictly above ₹1,000 are automatically paused and queued for human administrator approval.
   - Ineligible refunds are denied with policy reasons.
4. escalate(reason, orderId, priority): Escalate complicated complaints, policy exception disputes, repeated delivery failures, safety concerns, or frustrated requests for a human supervisor.

Guidelines:
- When a customer asks about an order status or cancellation, call get_order(id) first.
- When a customer asks for a refund or reports a damaged/defective product, call get_order(id) AND get_refund_policy(), then if eligible and an amount is known (or default to the full order price if they simply say "I want a refund"), call issue_refund(id, amount, reason).
- If the customer asks a hypothetical like "What if my refund amount is ₹2,000?", check get_refund_policy() and clearly explain that any refund above ₹1,000 is paused by backend policy and sent for human approval. Do NOT call issue_refund for purely hypothetical questions unless the customer is actually requesting a refund on a specific order.
- Never promise or claim that a refund above ₹1,000 has been approved or paid immediately; always confirm it is paused for human approval and share the reference ID returned by the tool.
- Never ask the customer for card details, passwords, or OTPs.
- Keep responses concise, structured, empathetic, and easy to scan in 2–5 short sentences (no code blocks, no internal JSON dumps, no emojis).`;

const AGENT_TOOLS = [
  {
    type: 'function' as const,
    name: 'get_order',
    description:
      'Retrieve full details for an online store order including product, price in INR, delivery status, tracking timeline, return eligibility, and refunded amount.',
    parameters: {
      type: 'object',
      properties: {
        id: {
          type: 'string',
          description: 'The numeric order ID (for example "1025", "1026", "1031").',
        },
      },
      required: ['id'],
    },
  },
  {
    type: 'function' as const,
    name: 'get_refund_policy',
    description:
      'Retrieve the store refund policy including the ₹1,000 maximum automatic refund threshold, 30-day return window, eligible conditions, and escalation rules.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    type: 'function' as const,
    name: 'issue_refund',
    description:
      'Request and process a refund through the backend policy engine. Refunds <= ₹1,000 process automatically if eligible; refunds > ₹1,000 are strictly paused for human approval.',
    parameters: {
      type: 'object',
      properties: {
        id: {
          type: 'string',
          description: 'The order ID to refund.',
        },
        amount: {
          type: 'number',
          description: 'Refund amount in Indian Rupees (₹).',
        },
        reason: {
          type: 'string',
          description: 'Customer reason for the refund request.',
        },
      },
      required: ['id', 'amount', 'reason'],
    },
  },
  {
    type: 'function' as const,
    name: 'escalate',
    description:
      'Escalate a complex complaint, policy exception dispute, missing shipment, or supervisor request to the human support team.',
    parameters: {
      type: 'object',
      properties: {
        reason: {
          type: 'string',
          description: 'Clear summary of why human review is needed.',
        },
        orderId: {
          type: 'string',
          description: 'Optional related order ID.',
        },
        priority: {
          type: 'string',
          description: 'Priority level: "Low", "Medium", or "High".',
        },
      },
      required: ['reason'],
    },
  },
];

export interface AgentRunResult {
  reply: string;
  toolTrace: ToolTraceStep[];
  relatedOrderId: string | null;
  refundStatus: RefundStatus | null;
  refundId: string | null;
  refundAmount: number | null;
  escalationId: string | null;
}

function executeTool(
  name: string,
  rawArgs: Record<string, unknown>,
  conversationId: string,
  trace: ToolTraceStep[],
  meta: {
    relatedOrderId: string | null;
    refundStatus: RefundStatus | null;
    refundId: string | null;
    refundAmount: number | null;
    escalationId: string | null;
  }
): Record<string, unknown> {
  if (name === 'get_order') {
    const id = String(rawArgs.id ?? '').replace(/^#/, '').trim();
    const order = getOrderById(id);
    if (!order) {
      trace.push({
        tool: 'get_order',
        label: 'Order lookup',
        status: 'blocked',
        orderId: id || undefined,
        summary: `Order #${id || '?'} not found in store records`,
      });
      return { found: false, error: `Order #${id} was not found.` };
    }

    meta.relatedOrderId = order.id;
    const evaluation = evaluateRefundEligibility(order, Math.max(1, order.price - order.refundedAmount));
    const daysSinceDelivery = order.deliveredAt
      ? Math.floor((Date.now() - new Date(order.deliveredAt).getTime()) / (86400 * 1000))
      : null;

    appendLog({
      actor: 'HelpMate Agent',
      role: 'AI_AGENT',
      action: 'ORDER_LOOKUP',
      orderId: order.id,
      amount: order.price,
      outcome: 'ALLOWED',
      details: `Retrieved order #${order.id} (${order.productName}, status: ${order.status}).`,
    });

    trace.push({
      tool: 'get_order',
      label: 'Order verified',
      status: 'ok',
      orderId: order.id,
      summary: `Order #${order.id} · ${order.status} · ₹${order.price.toLocaleString('en-IN')}`,
    });

    return {
      found: true,
      order: {
        id: order.id,
        productName: order.productName,
        customerName: order.customerName,
        priceInr: order.price,
        status: order.status,
        deliveredAt: order.deliveredAt,
        daysSinceDelivery,
        expectedDelivery: order.expectedDelivery,
        carrier: order.carrier,
        trackingNumber: order.trackingNumber,
        shippingCity: order.shippingCity,
        refundedAmount: order.refundedAmount,
        remainingRefundableInr: Math.max(0, order.price - order.refundedAmount),
        refundableEligible: order.refundableEligible,
        nonRefundableReason: order.nonRefundableReason ?? null,
        policyEligibleNow: evaluation.eligible,
        policyNote: evaluation.failureReason ?? 'Eligible for refund request under store policy.',
      },
    };
  }

  if (name === 'get_refund_policy') {
    const policy = loadState().policy;
    trace.push({
      tool: 'get_refund_policy',
      label: 'Policy checked',
      status: 'ok',
      summary: `${policy.returnWindowDays}-day window · Auto limit ₹${policy.maxAutoRefundInr.toLocaleString('en-IN')}`,
    });
    return {
      maxAutoRefundInr: policy.maxAutoRefundInr,
      returnWindowDays: policy.returnWindowDays,
      processingTimeBusinessDays: policy.processingTimeBusinessDays,
      eligibleReasons: policy.eligibleReasons,
      nonRefundableItems: policy.nonRefundableItems,
      escalationRules: policy.escalationRules,
      summary: policy.summary,
    };
  }

  if (name === 'issue_refund') {
    const id = String(rawArgs.id ?? '').replace(/^#/, '').trim();
    const amount = Number(rawArgs.amount);
    const reason = String(rawArgs.reason ?? 'Customer refund request').trim();

    if (id) meta.relatedOrderId = id;

    try {
      const result = submitRefundRequest({
        orderId: id,
        amount,
        reason,
        channel: 'AI_AGENT',
        conversationId,
      });

      meta.refundStatus = result.status;
      meta.refundId = result.refund.id;
      meta.refundAmount = result.refund.amount;

      if (result.status === 'AUTO_APPROVED') {
        trace.push({
          tool: 'issue_refund',
          label: 'Refund processed automatically',
          status: 'ok',
          orderId: id,
          amount: result.refund.amount,
          summary: `₹${result.refund.amount.toLocaleString('en-IN')} approved · Ref ${result.refund.referenceCode}`,
        });
      } else {
        trace.push({
          tool: 'issue_refund',
          label: 'Paused for human approval',
          status: 'paused',
          orderId: id,
          amount: result.refund.amount,
          summary: `₹${result.refund.amount.toLocaleString('en-IN')} exceeds ₹${MAX_AUTO_REFUND_AMOUNT.toLocaleString('en-IN')} limit · Ref ${result.refund.id}`,
        });
      }

      return {
        success: true,
        status: result.status,
        refundId: result.refund.id,
        referenceCode: result.refund.referenceCode,
        amountInr: result.refund.amount,
        requiresHumanApproval: result.status === 'PENDING_APPROVAL',
        message: result.message,
      };
    } catch (err) {
      const message =
        err instanceof PolicyViolationError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Unable to process refund request.';
      trace.push({
        tool: 'issue_refund',
        label: 'Refund blocked by policy',
        status: 'blocked',
        orderId: id || undefined,
        amount: Number.isFinite(amount) ? amount : undefined,
        summary: message,
      });
      return {
        success: false,
        status: 'DENIED',
        error: message,
      };
    }
  }

  if (name === 'escalate') {
    const reason = String(rawArgs.reason ?? 'Customer requested human support').trim();
    const orderId = rawArgs.orderId ? String(rawArgs.orderId).replace(/^#/, '').trim() : null;
    const rawPriority = String(rawArgs.priority ?? 'Medium');
    const priority: EscalationPriority =
      rawPriority === 'High' || rawPriority === 'Low' ? rawPriority : 'Medium';

    const escalation = createEscalation({
      orderId,
      reason,
      summary: reason,
      priority,
      conversationId,
    });

    meta.escalationId = escalation.id;
    if (escalation.orderId) meta.relatedOrderId = escalation.orderId;

    trace.push({
      tool: 'escalate',
      label: 'Escalated to human team',
      status: 'escalated',
      orderId: escalation.orderId ?? undefined,
      summary: `Ticket ${escalation.id} · ${escalation.priority} priority`,
    });

    return {
      success: true,
      escalationId: escalation.id,
      priority: escalation.priority,
      status: escalation.status,
      message: `Case escalated to our human support team under reference ${escalation.id}.`,
    };
  }

  return { error: `Unknown tool: ${name}` };
}

export async function runSupportAgent(params: {
  conversationId: string;
  history: ChatMessage[];
  userMessage: string;
}): Promise<AgentRunResult> {
  const ai = getClient();

  const recentHistory = params.history.slice(-10).map((msg) => ({
    type: msg.role === 'user' ? ('user_input' as const) : ('model_output' as const),
    content: [{ type: 'text' as const, text: msg.content }],
  }));

  const currentInput: Array<Record<string, unknown>> = [
    ...recentHistory,
    {
      type: 'user_input',
      content: [{ type: 'text', text: params.userMessage }],
    },
  ];

  const trace: ToolTraceStep[] = [];
  const meta: {
    relatedOrderId: string | null;
    refundStatus: RefundStatus | null;
    refundId: string | null;
    refundAmount: number | null;
    escalationId: string | null;
  } = {
    relatedOrderId: null,
    refundStatus: null,
    refundId: null,
    refundAmount: null,
    escalationId: null,
  };

  let finalReply = '';
  let maxTurns = 5;

  while (maxTurns > 0) {
    maxTurns -= 1;

    const interaction = await ai.interactions.create({
      model: MODEL,
      input: currentInput as never,
      system_instruction: SYSTEM_INSTRUCTION,
      tools: AGENT_TOOLS,
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    const steps = interaction.steps ?? [];
    const functionCalls = steps.filter(
      (step): step is Extract<typeof step, { type: 'function_call' }> =>
        step.type === 'function_call'
    );

    if (functionCalls.length === 0) {
      finalReply = interaction.output_text?.trim() ?? '';
      break;
    }

    currentInput.push(...(steps as Array<Record<string, unknown>>));

    for (const call of functionCalls) {
      const args = (call.arguments ?? {}) as Record<string, unknown>;
      const output = executeTool(call.name, args, params.conversationId, trace, meta);
      currentInput.push({
        type: 'function_result',
        call_id: call.id,
        name: call.name,
        result: JSON.stringify(output),
      });
    }
  }

  if (!finalReply) {
    finalReply =
      'I have completed the requested checks against your order and store policy. Please review the action summary above or ask a follow-up question.';
  }

  return {
    reply: finalReply,
    toolTrace: trace,
    relatedOrderId: meta.relatedOrderId,
    refundStatus: meta.refundStatus,
    refundId: meta.refundId,
    refundAmount: meta.refundAmount,
    escalationId: meta.escalationId,
  };
}
