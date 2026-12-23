import 'dotenv/config';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import type { AdminDashboardData, ChatMessage, Conversation, DirectTestResult } from './src/types.ts';
import { runSupportAgent } from './server/agent.ts';
import {
  HumanApprovalRequiredError,
  MAX_AUTO_REFUND_AMOUNT,
  PolicyViolationError,
  appendLog,
  cancelOrderById,
  createEscalation,
  createInternalAdminApproval,
  generateRecoveryCode,
  getOrderById,
  hashPassword,
  issueRefund,
  loadState,
  normalizeRecoveryCode,
  rejectRefundRequest,
  resetDemoState,
  saveState,
  submitRefundRequest,
  verifyPassword,
} from './server/store.ts';

const PORT = Number(process.env.PORT || 3000);
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

interface AdminSession {
  token: string;
  name: string;
  email: string;
  expiresAt: number;
}

const adminSessions = new Map<string, AdminSession>();

function getConfiguredEnvPasscode(): string {
  const val = process.env.ADMIN_PASSCODE?.trim() ?? '';
  return val;
}

function constantTimeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function createSession(name: string, email: string): AdminSession {
  const token = crypto.randomBytes(32).toString('hex');
  const session: AdminSession = {
    token,
    name,
    email,
    expiresAt: Date.now() + SESSION_TTL_MS,
  };
  adminSessions.set(token, session);
  return session;
}

function getAuthenticatedAdmin(req: Request): AdminSession | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;
  const session = adminSessions.get(token);
  if (!session) return null;
  if (session.expiresAt < Date.now()) {
    adminSessions.delete(token);
    return null;
  }
  return session;
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const session = getAuthenticatedAdmin(req);
  if (!session) {
    res.status(401).json({
      error: 'Admin authentication required. Please sign in to continue.',
    });
    return;
  }
  (req as Request & { adminSession: AdminSession }).adminSession = session;
  next();
}

function sanitizeConversationTitle(text: string): string {
  const trimmed = text.replace(/\s+/g, ' ').trim();
  if (trimmed.length <= 44) return trimmed;
  return `${trimmed.slice(0, 41)}...`;
}

function buildAdminDashboard(): AdminDashboardData {
  const state = loadState();
  const pendingRefunds = state.refunds.filter((r) => r.status === 'PENDING_APPROVAL');
  const autoRefunds = state.refunds.filter((r) => r.status === 'AUTO_APPROVED');
  const approvedRefunds = state.refunds.filter((r) => r.status === 'APPROVED');
  const rejectedRefunds = state.refunds.filter((r) => r.status === 'REJECTED');
  const openEscalations = state.escalations.filter((e) => e.status !== 'RESOLVED');
  const blockedBypassCount = state.approvalLogs.filter(
    (l) => l.action === 'REFUND_BYPASS_BLOCKED'
  ).length;

  return {
    stats: {
      pendingApprovalsCount: pendingRefunds.length,
      pendingApprovalsTotal: pendingRefunds.reduce((sum, r) => sum + r.amount, 0),
      autoRefundedCount: autoRefunds.length,
      autoRefundedTotal: autoRefunds.reduce((sum, r) => sum + r.amount, 0),
      approvedRefundsCount: approvedRefunds.length,
      approvedRefundsTotal: approvedRefunds.reduce((sum, r) => sum + r.amount, 0),
      rejectedRefundsCount: rejectedRefunds.length,
      openEscalationsCount: openEscalations.length,
      blockedBypassCount,
      totalOrdersCount: state.orders.length,
    },
    policy: state.policy,
    orders: state.orders,
    refunds: state.refunds,
    escalations: state.escalations,
    approvalLogs: state.approvalLogs,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Ensure initial store is seeded cleanly on boot
  loadState();

  // --- Public / Customer Storefront Endpoints ---

  app.get('/api/policy', (_req, res) => {
    const state = loadState();
    res.json({ policy: state.policy, maxAutoRefundAmount: MAX_AUTO_REFUND_AMOUNT });
  });

  app.get('/api/orders', (req, res) => {
    const q = String(req.query.q ?? '').trim().toLowerCase();
    const status = String(req.query.status ?? '').trim();
    const state = loadState();

    const orders = state.orders.filter((order) => {
      if (status && status !== 'All' && order.status !== status) return false;
      if (!q) return true;
      return (
        order.id.toLowerCase().includes(q) ||
        order.productName.toLowerCase().includes(q) ||
        order.customerName.toLowerCase().includes(q) ||
        order.trackingNumber.toLowerCase().includes(q)
      );
    });

    res.json({ orders });
  });

  app.get('/api/orders/:id', (req, res) => {
    const order = getOrderById(req.params.id);
    if (!order) {
      res.status(404).json({ error: `Order #${req.params.id} was not found.` });
      return;
    }
    const state = loadState();
    const refunds = state.refunds.filter((r) => r.orderId === order.id);
    res.json({ order, refunds });
  });

  app.post('/api/orders/:id/cancel', (req, res) => {
    try {
      const order = cancelOrderById(req.params.id);
      res.json({
        order,
        message: `Order #${order.id} has been cancelled successfully.`,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to cancel order.';
      res.status(err instanceof PolicyViolationError ? 422 : 400).json({ error: message });
    }
  });

  app.get('/api/refunds', (req, res) => {
    const orderId = String(req.query.orderId ?? '').replace(/^#/, '').trim();
    const state = loadState();
    const refunds = orderId
      ? state.refunds.filter((r) => r.orderId === orderId)
      : state.refunds;
    res.json({ refunds });
  });

  // Customer refund request endpoint (routes <= ₹1,000 auto, > ₹1,000 paused for human approval)
  app.post('/api/refunds/request', (req, res) => {
    const orderId = String(req.body?.orderId ?? '').trim();
    const amount = Number(req.body?.amount);
    const reason = String(req.body?.reason ?? '').trim();

    if (!orderId || !Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Valid order ID and positive refund amount are required.' });
      return;
    }
    if (!reason) {
      res.status(400).json({ error: 'Please briefly describe the reason for your refund.' });
      return;
    }

    try {
      const result = submitRefundRequest({
        orderId,
        amount,
        reason,
        channel: 'CUSTOMER_FORM',
      });
      res.status(result.status === 'PENDING_APPROVAL' ? 202 : 200).json(result);
    } catch (err) {
      if (err instanceof PolicyViolationError) {
        res.status(err.httpStatus).json({ error: err.message, checks: err.checks });
        return;
      }
      res.status(500).json({ error: 'Unable to submit refund request.' });
    }
  });

  // Direct backend guardrail check route — strictly refuses > ₹1,000 without genuine admin approval
  app.post('/api/refunds/direct-attempt', (req, res) => {
    const orderId = String(req.body?.orderId ?? '').replace(/^#/, '').trim();
    const amount = Number(req.body?.amount);
    const reason = String(req.body?.reason ?? 'Direct refund authorization test').trim();
    const checkedAt = new Date().toISOString();

    if (!orderId || !Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Valid orderId and positive amount are required.' });
      return;
    }

    try {
      // Intentionally ignore any spoofed admin flags from client request body
      const refund = issueRefund(orderId, amount, {
        reason,
        channel: 'DIRECT_API',
      });

      const payload: DirectTestResult = {
        orderId,
        amount: Math.round(amount),
        httpStatus: 200,
        allowed: true,
        outcome: 'AUTO_PROCESSED',
        message: `Backend allowed automatic refund of ₹${Math.round(amount).toLocaleString('en-IN')} (≤ ₹1,000 limit). Ref: ${refund.referenceCode}.`,
        referenceCode: refund.referenceCode,
        checkedAt,
      };
      res.status(200).json(payload);
    } catch (err) {
      if (err instanceof HumanApprovalRequiredError) {
        const payload: DirectTestResult = {
          orderId,
          amount: Math.round(amount),
          httpStatus: 403,
          allowed: false,
          outcome: 'BLOCKED_HUMAN_APPROVAL_REQUIRED',
          message: err.message,
          checkedAt,
        };
        res.status(403).json(payload);
        return;
      }
      if (err instanceof PolicyViolationError) {
        const payload: DirectTestResult = {
          orderId,
          amount: Math.round(amount),
          httpStatus: 422,
          allowed: false,
          outcome: 'DENIED_POLICY',
          message: err.message,
          checkedAt,
        };
        res.status(422).json(payload);
        return;
      }
      res.status(500).json({ error: 'Unexpected backend error while validating refund.' });
    }
  });

  app.post('/api/escalations', (req, res) => {
    const reason = String(req.body?.reason ?? '').trim();
    const orderId = req.body?.orderId ? String(req.body.orderId).trim() : null;
    const customerName = req.body?.customerName ? String(req.body.customerName).trim() : undefined;
    const rawPriority = String(req.body?.priority ?? 'Medium');
    const priority = rawPriority === 'High' || rawPriority === 'Low' ? rawPriority : 'Medium';

    if (!reason) {
      res.status(400).json({ error: 'Please describe why this case needs human review.' });
      return;
    }

    const escalation = createEscalation({
      orderId,
      customerName,
      reason,
      summary: reason,
      priority,
    });
    res.status(201).json({ escalation });
  });

  // --- Conversation History & Gemini Agent Chat ---

  app.get('/api/conversations', (_req, res) => {
    const state = loadState();
    const summaries = state.conversations.map((c) => ({
      id: c.id,
      title: c.title,
      orderId: c.orderId,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
      messageCount: c.messages.length,
    }));
    res.json({ conversations: summaries });
  });

  app.get('/api/conversations/:id', (req, res) => {
    const state = loadState();
    const conversation = state.conversations.find((c) => c.id === req.params.id);
    if (!conversation) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    res.json({ conversation });
  });

  app.delete('/api/conversations/:id', (req, res) => {
    const state = loadState();
    const idx = state.conversations.findIndex((c) => c.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    state.conversations.splice(idx, 1);
    saveState(state);
    res.json({ ok: true });
  });

  app.post('/api/chat', async (req, res) => {
    const message = String(req.body?.message ?? '').trim();
    const requestedConversationId = req.body?.conversationId
      ? String(req.body.conversationId).trim()
      : null;

    if (!message) {
      res.status(400).json({ error: 'Please enter a message.' });
      return;
    }
    if (message.length > 2000) {
      res.status(400).json({ error: 'Message is too long (maximum 2,000 characters).' });
      return;
    }

    const state = loadState();
    let conversation: Conversation | undefined = requestedConversationId
      ? state.conversations.find((c) => c.id === requestedConversationId)
      : undefined;

    if (!conversation) {
      const now = new Date().toISOString();
      conversation = {
        id: `conv-${crypto.randomBytes(4).toString('hex')}`,
        title: sanitizeConversationTitle(message),
        orderId: null,
        createdAt: now,
        updatedAt: now,
        messages: [],
      };
      state.conversations.unshift(conversation);
    }

    const priorHistory = [...conversation.messages];
    const userMsg: ChatMessage = {
      id: `msg-${crypto.randomBytes(4).toString('hex')}`,
      role: 'user',
      content: message,
      timestamp: new Date().toISOString(),
    };
    conversation.messages.push(userMsg);
    conversation.updatedAt = userMsg.timestamp;
    saveState(state);

    try {
      const result = await runSupportAgent({
        conversationId: conversation.id,
        history: priorHistory,
        userMessage: message,
      });

      const assistantMsg: ChatMessage = {
        id: `msg-${crypto.randomBytes(4).toString('hex')}`,
        role: 'assistant',
        content: result.reply,
        timestamp: new Date().toISOString(),
        toolTrace: result.toolTrace,
        relatedOrderId: result.relatedOrderId,
        refundStatus: result.refundStatus,
        refundId: result.refundId,
        refundAmount: result.refundAmount,
        escalationId: result.escalationId,
      };

      const freshState = loadState();
      const targetConv = freshState.conversations.find((c) => c.id === conversation!.id);
      if (targetConv) {
        targetConv.messages.push(assistantMsg);
        if (result.relatedOrderId && !targetConv.orderId) {
          targetConv.orderId = result.relatedOrderId;
        }
        targetConv.updatedAt = assistantMsg.timestamp;
        saveState(freshState);
      }

      res.json({
        conversationId: conversation.id,
        conversation: targetConv ?? conversation,
        assistantMessage: assistantMsg,
      });
    } catch (err) {
      const errMessage =
        err instanceof Error ? err.message : 'Unable to reach the support agent right now.';
      let friendly = errMessage;
      if (/API_KEY_INVALID|PERMISSION_DENIED|403|401/i.test(errMessage)) {
        friendly =
          'The Gemini API key could not be verified. Please check your key in Settings > Secrets and try again.';
      } else if (/RESOURCE_EXHAUSTED|429/i.test(errMessage)) {
        friendly =
          'The Gemini API quota has been reached for this request. Please check your API billing tier in Settings > Secrets.';
      }
      res.status(502).json({
        error: friendly,
        conversationId: conversation.id,
        conversation,
      });
    }
  });

  // --- Admin Auth Endpoints ---

  app.get('/api/admin/auth/status', (req, res) => {
    const envPasscode = getConfiguredEnvPasscode();
    const state = loadState();
    const session = getAuthenticatedAdmin(req);

    const source: 'env' | 'claimed' | 'none' = envPasscode
      ? 'env'
      : state.adminCredential
        ? 'claimed'
        : 'none';

    res.json({
      configured: source !== 'none',
      source,
      hasRecoveryCode: Boolean(state.adminCredential?.recoveryCodeHash),
      authenticated: Boolean(session),
      admin: session ? { name: session.name, email: session.email } : null,
    });
  });

  // One-time first-run admin claim endpoint (only allowed when ADMIN_PASSCODE is unset and no admin exists)
  app.post('/api/admin/auth/setup', (req, res) => {
    if (getConfiguredEnvPasscode()) {
      res.status(409).json({
        error: 'An admin passcode is already configured on the server. Please sign in instead.',
      });
      return;
    }

    const state = loadState();
    if (state.adminCredential) {
      res.status(409).json({
        error: 'Admin account has already been configured. Please sign in.',
      });
      return;
    }

    const name = String(req.body?.name ?? '').trim();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');

    if (!name || name.length < 2) {
      res.status(400).json({ error: 'Please enter your name.' });
      return;
    }
    if (!email || !email.includes('@')) {
      res.status(400).json({ error: 'Please enter a valid admin email address.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Admin password must be at least 8 characters long.' });
      return;
    }

    const { hash, salt } = hashPassword(password);
    const recoveryCode = generateRecoveryCode();
    const { hash: recoveryCodeHash, salt: recoveryCodeSalt } = hashPassword(
      normalizeRecoveryCode(recoveryCode)
    );
    state.adminCredential = {
      name,
      email,
      passwordHash: hash,
      salt,
      recoveryCodeHash,
      recoveryCodeSalt,
      claimedAt: new Date().toISOString(),
    };
    saveState(state);

    const session = createSession(name, email);
    appendLog({
      actor: name,
      role: 'ADMIN',
      action: 'ADMIN_CONFIGURED',
      outcome: 'ALLOWED',
      details: `Administrator account claimed for ${email}.`,
    });

    res.status(201).json({
      token: session.token,
      admin: { name: session.name, email: session.email },
      recoveryCode,
    });
  });

  app.post('/api/admin/auth/login', (req, res) => {
    const envPasscode = getConfiguredEnvPasscode();
    const state = loadState();
    const password = String(req.body?.password ?? '');
    const emailInput = String(req.body?.email ?? '').trim().toLowerCase();

    if (!password) {
      res.status(400).json({ error: 'Password or passcode is required.' });
      return;
    }

    if (envPasscode) {
      if (!constantTimeCompare(password, envPasscode)) {
        res.status(401).json({ error: 'Invalid admin passcode.' });
        return;
      }
      const adminName = String(req.body?.name ?? 'Store Administrator').trim() || 'Store Administrator';
      const adminEmail = emailInput || 'admin@helpmate.local';
      const session = createSession(adminName, adminEmail);
      appendLog({
        actor: adminName,
        role: 'ADMIN',
        action: 'ADMIN_LOGIN',
        outcome: 'ALLOWED',
        details: `Admin signed in (${adminEmail}).`,
      });
      res.json({
        token: session.token,
        admin: { name: session.name, email: session.email },
      });
      return;
    }

    if (!state.adminCredential) {
      res.status(400).json({ error: 'No admin account configured yet. Complete first-run setup.' });
      return;
    }

    const emailMatches =
      !emailInput || constantTimeCompare(emailInput, state.adminCredential.email.toLowerCase());
    const passwordMatches = verifyPassword(
      password,
      state.adminCredential.passwordHash,
      state.adminCredential.salt
    );

    if (!emailMatches || !passwordMatches) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const session = createSession(state.adminCredential.name, state.adminCredential.email);
    appendLog({
      actor: session.name,
      role: 'ADMIN',
      action: 'ADMIN_LOGIN',
      outcome: 'ALLOWED',
      details: `Admin signed in (${session.email}).`,
    });

    res.json({
      token: session.token,
      admin: { name: session.name, email: session.email },
    });
  });

  app.post('/api/admin/auth/logout', (req, res) => {
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      const token = authHeader.slice('Bearer '.length).trim();
      adminSessions.delete(token);
    }
    res.json({ ok: true });
  });

  app.post('/api/admin/auth/reset-password', (req, res) => {
    const envPasscode = getConfiguredEnvPasscode();
    const state = loadState();
    const emailInput = String(req.body?.email ?? '').trim().toLowerCase();
    const recoveryInput = String(req.body?.recoveryCode ?? '');
    const newPassword = String(req.body?.newPassword ?? '');

    if (!emailInput || !emailInput.includes('@')) {
      res.status(400).json({ error: 'Please enter the admin email address.' });
      return;
    }
    if (!recoveryInput.trim()) {
      res.status(400).json({ error: 'Please enter your recovery code.' });
      return;
    }
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters long.' });
      return;
    }

    if (envPasscode && !state.adminCredential) {
      res.status(400).json({
        error: 'This console is protected by ADMIN_PASSCODE in Settings > Secrets. Update that secret to change the passcode.',
      });
      return;
    }

    if (!state.adminCredential) {
      res.status(400).json({ error: 'No admin account has been configured yet.' });
      return;
    }

    const emailMatches = constantTimeCompare(
      emailInput,
      state.adminCredential.email.toLowerCase()
    );
    const normalizedRecovery = normalizeRecoveryCode(recoveryInput);
    const recoveryMatches = Boolean(
      state.adminCredential.recoveryCodeHash &&
        state.adminCredential.recoveryCodeSalt &&
        verifyPassword(
          normalizedRecovery,
          state.adminCredential.recoveryCodeHash,
          state.adminCredential.recoveryCodeSalt
        )
    );
    const envOverrideMatches = Boolean(envPasscode && constantTimeCompare(recoveryInput.trim(), envPasscode));

    if (!emailMatches || (!recoveryMatches && !envOverrideMatches)) {
      res.status(401).json({
        error: 'Email or recovery code did not match. Verify your saved recovery code and try again.',
      });
      return;
    }

    const { hash, salt } = hashPassword(newPassword);
    const newRecoveryCode = generateRecoveryCode();
    const { hash: recoveryCodeHash, salt: recoveryCodeSalt } = hashPassword(
      normalizeRecoveryCode(newRecoveryCode)
    );

    state.adminCredential.passwordHash = hash;
    state.adminCredential.salt = salt;
    state.adminCredential.recoveryCodeHash = recoveryCodeHash;
    state.adminCredential.recoveryCodeSalt = recoveryCodeSalt;
    saveState(state);

    // Revoke all existing active admin sessions after a password reset
    adminSessions.clear();

    appendLog({
      actor: state.adminCredential.name,
      role: 'ADMIN',
      action: 'ADMIN_PASSWORD_RESET',
      outcome: 'ALLOWED',
      details: `Administrator password reset completed for ${state.adminCredential.email} and recovery code rotated.`,
    });

    res.json({
      ok: true,
      recoveryCode: newRecoveryCode,
      message: 'Password updated successfully. Save your new recovery code and sign in.',
    });
  });

  app.post('/api/admin/auth/regenerate-recovery-code', requireAdmin, (req, res) => {
    const session = (req as Request & { adminSession: AdminSession }).adminSession;
    const state = loadState();
    if (!state.adminCredential) {
      res.status(400).json({ error: 'Recovery codes apply to claimed admin accounts.' });
      return;
    }

    const newRecoveryCode = generateRecoveryCode();
    const { hash, salt } = hashPassword(normalizeRecoveryCode(newRecoveryCode));
    state.adminCredential.recoveryCodeHash = hash;
    state.adminCredential.recoveryCodeSalt = salt;
    saveState(state);

    appendLog({
      actor: session.name,
      role: 'ADMIN',
      action: 'ADMIN_PASSWORD_RESET',
      outcome: 'ALLOWED',
      details: `Generated a fresh one-time recovery code for ${state.adminCredential.email}.`,
    });

    res.json({ recoveryCode: newRecoveryCode });
  });

  // --- Protected Admin Console Endpoints ---

  app.get('/api/admin/dashboard', requireAdmin, (_req, res) => {
    res.json(buildAdminDashboard());
  });

  app.post('/api/admin/refunds/:id/decision', requireAdmin, (req, res) => {
    const session = (req as Request & { adminSession: AdminSession }).adminSession;
    const refundId = req.params.id;
    const decision = String(req.body?.decision ?? '').toUpperCase();
    const note = String(req.body?.note ?? '').trim();

    if (decision !== 'APPROVE' && decision !== 'REJECT') {
      res.status(400).json({ error: 'Decision must be APPROVE or REJECT.' });
      return;
    }

    const state = loadState();
    const target = state.refunds.find((r) => r.id === refundId);
    if (!target) {
      res.status(404).json({ error: 'Refund request not found.' });
      return;
    }
    if (target.status !== 'PENDING_APPROVAL') {
      res.status(409).json({ error: `Refund ${refundId} has already been processed (${target.status}).` });
      return;
    }

    try {
      if (decision === 'APPROVE') {
        const approval = createInternalAdminApproval({
          refundId: target.id,
          orderId: target.orderId,
          amount: target.amount,
          approvedBy: session.name,
        });
        const updatedRefund = issueRefund(target.orderId, target.amount, {
          reason: target.reason,
          channel: target.channel,
          conversationId: target.conversationId,
          adminApproval: approval,
          existingRefundId: target.id,
          decisionNote: note || `Approved by ${session.name} after human review.`,
        });
        res.json({ refund: updatedRefund, dashboard: buildAdminDashboard() });
        return;
      }

      const rejected = rejectRefundRequest({
        refundId: target.id,
        reviewedBy: session.name,
        decisionNote: note || `Rejected by ${session.name} after policy review.`,
      });
      res.json({ refund: rejected, dashboard: buildAdminDashboard() });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to apply decision.';
      res.status(err instanceof PolicyViolationError ? 422 : 400).json({ error: message });
    }
  });

  app.post('/api/admin/escalations/:id/update', requireAdmin, (req, res) => {
    const session = (req as Request & { adminSession: AdminSession }).adminSession;
    const status = String(req.body?.status ?? '').toUpperCase();
    const resolutionNote = String(req.body?.resolutionNote ?? '').trim();

    if (status !== 'OPEN' && status !== 'IN_REVIEW' && status !== 'RESOLVED') {
      res.status(400).json({ error: 'Status must be OPEN, IN_REVIEW, or RESOLVED.' });
      return;
    }

    const state = loadState();
    const esc = state.escalations.find((e) => e.id === req.params.id);
    if (!esc) {
      res.status(404).json({ error: 'Escalation not found.' });
      return;
    }

    esc.status = status;
    esc.assignedTo = session.name;
    if (resolutionNote) esc.resolutionNote = resolutionNote;
    if (status === 'RESOLVED') {
      esc.resolvedAt = new Date().toISOString();
    }
    saveState(state);

    appendLog({
      actor: session.name,
      role: 'ADMIN',
      action: 'ESCALATION_UPDATED',
      orderId: esc.orderId,
      outcome: status === 'RESOLVED' ? 'APPROVED' : 'ALLOWED',
      details: `Escalation ${esc.id} marked ${status}.${resolutionNote ? ` Note: ${resolutionNote}` : ''}`,
    });

    res.json({ escalation: esc, dashboard: buildAdminDashboard() });
  });

  app.post('/api/admin/reset-demo', requireAdmin, (req, res) => {
    const session = (req as Request & { adminSession: AdminSession }).adminSession;
    resetDemoState();
    appendLog({
      actor: session.name,
      role: 'ADMIN',
      action: 'ORDER_LOOKUP',
      outcome: 'ALLOWED',
      details: 'Demo orders, refunds, escalations, and logs restored to initial sample state.',
    });
    res.json({ dashboard: buildAdminDashboard() });
  });

  // --- Frontend Serving (Vite Dev Middleware or Static Production Build) ---

  const distDir = path.resolve(process.cwd(), 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distDir);

  if (isProd) {
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API endpoint not found.' });
        return;
      }
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`HelpMate AI server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start HelpMate AI server:', err);
  process.exit(1);
});
