import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  MessageSquare,
  Plus,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { Conversation, Order, ToolTraceStep } from '../types.ts';
import { formatDateTime, formatInr, formatShortDate, orderStatusTone, refundStatusLabel, refundStatusTone } from '../utils/format.ts';
import { ProductVisual } from './ProductVisual.tsx';

export interface ConversationSummary {
  id: string;
  title: string;
  orderId: string | null;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
}

interface SupportDeskViewProps {
  conversations: ConversationSummary[];
  activeConversation: Conversation | null;
  orders: Order[];
  sending: boolean;
  chatError: string | null;
  onSelectConversation: (id: string) => void;
  onNewConversation: () => void;
  onDeleteConversation: (id: string) => void;
  onSendMessage: (message: string) => void;
  onOpenOrder: (orderId: string) => void;
  onOpenAdmin: () => void;
}

const QUICK_SCENARIOS = [
  {
    title: 'Auto-refund eligible (₹800)',
    subtitle: 'Order #1025 · Damaged desk lamp',
    prompt: 'I received a damaged product. My order ID is 1025. I want a refund.',
  },
  {
    title: 'Human approval required (₹2,000)',
    subtitle: 'Order #1031 · Bluetooth speaker',
    prompt: 'My order #1031 Bluetooth speaker stopped working. I need a full refund of ₹2,000.',
  },
  {
    title: 'Track shipment in transit',
    subtitle: 'Order #1029 · Travel mug',
    prompt: 'Where is my order #1029? Has it been delivered yet?',
  },
  {
    title: 'Out-of-window complaint',
    subtitle: 'Order #1028 · Escalate to human',
    prompt: 'Order #1028 backpack zipper broke after 45 days. Can I speak to a human manager for an exception?',
  },
];

function TraceIcon({ status }: { status: ToolTraceStep['status'] }) {
  if (status === 'ok') return <CheckCircle2 className="w-3.5 h-3.5 text-[#15803D] shrink-0" />;
  if (status === 'paused') return <Clock className="w-3.5 h-3.5 text-[#B45309] shrink-0" />;
  if (status === 'escalated') return <AlertTriangle className="w-3.5 h-3.5 text-[#B91C1C] shrink-0" />;
  return <ShieldAlert className="w-3.5 h-3.5 text-[#B91C1C] shrink-0" />;
}

export function SupportDeskView({
  conversations,
  activeConversation,
  orders,
  sending,
  chatError,
  onSelectConversation,
  onNewConversation,
  onDeleteConversation,
  onSendMessage,
  onOpenOrder,
  onOpenAdmin,
}: SupportDeskViewProps) {
  const [input, setInput] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeConversation?.messages.length, sending]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending) return;
    setInput('');
    onSendMessage(trimmed);
  };

  // Identify most recently referenced order for the right-hand contextual rail
  const latestOrderId = (() => {
    const msgs = activeConversation?.messages ?? [];
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].relatedOrderId) return msgs[i].relatedOrderId;
    }
    return activeConversation?.orderId ?? null;
  })();

  const referencedOrder = latestOrderId ? orders.find((o) => o.id === latestOrderId) ?? null : null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] xl:grid-cols-[260px_minmax(0,1fr)_300px] min-h-[calc(100vh-65px)]">
      {/* Left Sidebar: Saved Conversations & Quick Demo Scenarios */}
      <aside className="border-b lg:border-b-0 lg:border-r border-[#E2E6EC]/80 bg-white/85 backdrop-blur-sm p-4 flex flex-col gap-6">
        <div>
          <button
            type="button"
            onClick={onNewConversation}
            className="w-full flex items-center justify-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#0D625B] transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4 shrink-0" />
            New conversation
          </button>
        </div>

        <div className="flex flex-col gap-2">
          <h2 className="text-xs font-semibold text-[#64748B] px-2">Saved history</h2>
          {conversations.length === 0 ? (
            <p className="text-xs text-[#64748B] px-2 py-3">
              No saved chats yet. Start a conversation to keep a record.
            </p>
          ) : (
            <ul className="flex flex-col gap-1 max-h-60 overflow-y-auto pr-1">
              {conversations.map((conv) => {
                const isActive = activeConversation?.id === conv.id;
                return (
                  <li key={conv.id} className="group flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onSelectConversation(conv.id)}
                      className={`flex-1 min-w-0 text-left px-2.5 py-2 rounded-md transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#ECF7F6] text-[#0F172A]'
                          : 'text-[#475569] hover:bg-[#F1F4F7] hover:text-[#0F172A]'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <MessageSquare className="w-3.5 h-3.5 shrink-0 text-[#64748B]" />
                        <span className="text-sm font-medium truncate">{conv.title}</span>
                      </div>
                      <div className="mt-0.5 pl-5 text-xs text-[#64748B] flex items-center gap-1.5 tabular-nums">
                        {conv.orderId && <span>#{conv.orderId}</span>}
                        {conv.orderId && <span aria-hidden="true">·</span>}
                        <span>{conv.messageCount} msgs</span>
                      </div>
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete conversation ${conv.title}`}
                      onClick={() => onDeleteConversation(conv.id)}
                      className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1.5 text-[#64748B] hover:text-[#B91C1C] transition-opacity cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="border-t border-[#E2E6EC] pt-5 flex flex-col gap-2">
          <h2 className="text-xs font-semibold text-[#64748B] px-2">Try a scenario</h2>
          <div className="flex flex-col gap-1.5">
            {QUICK_SCENARIOS.map((s) => (
              <button
                key={s.title}
                type="button"
                disabled={sending}
                onClick={() => onSendMessage(s.prompt)}
                className="text-left px-2.5 py-2 rounded-md border border-[#E2E6EC] hover:border-[#CBD5E1] hover:bg-[#F7F8FA] transition-colors disabled:opacity-50 cursor-pointer"
              >
                <div className="text-xs font-semibold text-[#0F172A]">{s.title}</div>
                <div className="text-xs text-[#64748B] mt-0.5">{s.subtitle}</div>
              </button>
            ))}
          </div>
        </div>
      </aside>

      {/* Center Column: Conversation Stream & Composer */}
      <section className="flex flex-col min-w-0 bg-transparent">
        <div className="px-6 py-4 border-b border-[#E2E6EC]/80 bg-white/80 backdrop-blur-sm flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-base font-semibold text-[#0F172A] truncate">
              {activeConversation ? activeConversation.title : 'Customer support assistant'}
            </h1>
            <p className="text-xs text-[#64748B] mt-0.5 flex items-center gap-2 tabular-nums">
              <span>Automatic refunds up to ₹1,000</span>
              <span aria-hidden="true">·</span>
              <span>Human approval enforced above ₹1,000</span>
            </p>
          </div>
          {referencedOrder && (
            <button
              type="button"
              onClick={() => onOpenOrder(referencedOrder.id)}
              className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-[#0F766E] hover:text-[#0D625B] whitespace-nowrap shrink-0 cursor-pointer"
            >
              View order #{referencedOrder.id}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Message List */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
          <div className="max-w-3xl mx-auto flex flex-col gap-6">
            {(!activeConversation || activeConversation.messages.length === 0) && !sending && (
              <div className="py-10 px-6 bg-white border border-[#E2E6EC] rounded-xl">
                <p className="text-xs font-medium text-[#0F766E]">HelpMate AI support desk</p>
                <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[#0F172A]">
                  Ask about an order, policy, or refund
                </h2>
                <p className="mt-2 text-sm text-[#475569] leading-relaxed max-w-xl">
                  The agent checks live order records and store policy before acting. Eligible
                  refunds up to ₹1,000 are issued automatically; requests above ₹1,000 are paused
                  by the backend for human administrator approval.
                </p>

                <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {QUICK_SCENARIOS.map((s) => (
                    <button
                      key={s.title}
                      type="button"
                      onClick={() => onSendMessage(s.prompt)}
                      className="text-left p-4 rounded-lg border border-[#E2E6EC] bg-[#F7F8FA] hover:bg-white hover:border-[#0F766E] transition-colors cursor-pointer"
                    >
                      <div className="text-sm font-semibold text-[#0F172A]">{s.title}</div>
                      <div className="text-xs text-[#64748B] mt-1">{s.subtitle}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeConversation?.messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div className="flex items-center gap-2 text-xs text-[#64748B] mb-1.5 px-1">
                    <span className="font-medium text-[#475569]">
                      {isUser ? 'Customer' : 'HelpMate AI'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formatDateTime(msg.timestamp)}</span>
                  </div>

                  <div
                    className={`max-w-[90%] sm:max-w-[82%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                      isUser
                        ? 'bg-[#0F172A] text-white'
                        : 'bg-white border border-[#E2E6EC] text-[#0F172A]'
                    }`}
                  >
                    {/* Verifiable agent tool execution trace */}
                    {!isUser && msg.toolTrace && msg.toolTrace.length > 0 && (
                      <div className="mb-3 pb-3 border-b border-[#E2E6EC] flex flex-col gap-1.5">
                        {msg.toolTrace.map((step, idx) => (
                          <div
                            key={`${msg.id}-step-${idx}`}
                            className="flex items-start gap-2 text-xs"
                          >
                            <TraceIcon status={step.status} />
                            <div className="min-w-0 flex-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                              <span className="font-semibold text-[#0F172A]">{step.label}</span>
                              <span className="text-[#64748B] tabular-nums">{step.summary}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="whitespace-pre-wrap">{msg.content}</div>

                    {/* Clear next-step footer when paused for human approval */}
                    {!isUser && msg.refundStatus === 'PENDING_APPROVAL' && (
                      <div className="mt-3 pt-3 border-t border-[#E2E6EC] flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#B45309] tabular-nums">
                          {refundStatusLabel(msg.refundStatus)}
                          {msg.refundId ? ` · Ref ${msg.refundId}` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={onOpenAdmin}
                          className="font-medium text-[#0F766E] hover:underline whitespace-nowrap cursor-pointer"
                        >
                          Review in Admin Console →
                        </button>
                      </div>
                    )}

                    {!isUser && msg.refundStatus === 'AUTO_APPROVED' && (
                      <div className="mt-3 pt-3 border-t border-[#E2E6EC] text-xs font-semibold text-[#15803D] tabular-nums">
                        {refundStatusLabel(msg.refundStatus)}
                        {msg.refundAmount ? ` · ${formatInr(msg.refundAmount)}` : ''}
                        {msg.refundId ? ` · Ref ${msg.refundId}` : ''}
                      </div>
                    )}

                    {!isUser && msg.escalationId && (
                      <div className="mt-3 pt-3 border-t border-[#E2E6EC] flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#B91C1C] tabular-nums">
                          Escalated · Ticket {msg.escalationId}
                        </span>
                        <button
                          type="button"
                          onClick={onOpenAdmin}
                          className="font-medium text-[#0F766E] hover:underline whitespace-nowrap cursor-pointer"
                        >
                          Open Escalations →
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {sending && (
              <div className="flex flex-col items-start">
                <div className="text-xs text-[#64748B] mb-1.5 px-1">HelpMate AI</div>
                <div className="rounded-xl px-4 py-3 bg-white border border-[#E2E6EC] text-sm text-[#475569]">
                  Checking order records and refund policy…
                </div>
              </div>
            )}

            {chatError && (
              <div
                role="alert"
                className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]"
              >
                {chatError}
              </div>
            )}

            <div ref={endRef} />
          </div>
        </div>

        {/* Composer */}
        <div className="border-t border-[#E2E6EC]/80 bg-white/85 backdrop-blur-sm px-4 sm:px-6 py-4">
          <form onSubmit={handleSubmit} className="max-w-3xl mx-auto flex items-end gap-3">
            <div className="flex-1">
              <label htmlFor="support-message" className="sr-only">
                Message HelpMate AI
              </label>
              <textarea
                id="support-message"
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSubmit(e);
                  }
                }}
                placeholder="Ask about an order (e.g., #1025, #1029, #1031) or request a refund…"
                className="w-full resize-none rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]"
              />
            </div>
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#0D625B] disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Send className="w-4 h-4 shrink-0" />
              Send
            </button>
          </form>
        </div>
      </section>

      {/* Right Contextual Rail: Order Snapshot or Guardrail Summary */}
      <aside className="hidden xl:flex flex-col gap-6 border-l border-[#E2E6EC]/80 bg-white/85 backdrop-blur-sm p-5">
        {referencedOrder ? (
          <div className="flex flex-col gap-4">
            <div>
              <p className="text-xs font-semibold text-[#64748B]">Referenced order</p>
              <h2 className="text-base font-semibold text-[#0F172A] mt-1 tabular-nums">
                Order #{referencedOrder.id}
              </h2>
            </div>

            <ProductVisual
              src={referencedOrder.imageUrl}
              alt={referencedOrder.productName}
              category={referencedOrder.category}
              className="w-full h-36"
            />

            <div>
              <div className="text-sm font-semibold text-[#0F172A]">
                {referencedOrder.productName}
              </div>
              <div className="text-xs text-[#64748B] mt-1">
                {referencedOrder.customerName} · {referencedOrder.shippingCity}
              </div>
            </div>

            <dl className="border-t border-[#E2E6EC] pt-3 flex flex-col gap-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#64748B]">Status</dt>
                <dd className={`font-semibold ${orderStatusTone(referencedOrder.status)}`}>
                  {referencedOrder.status}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#64748B]">Order total</dt>
                <dd className="font-mono font-medium text-[#0F172A] tabular-nums">
                  {formatInr(referencedOrder.price)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#64748B]">Refunded so far</dt>
                <dd className="font-mono text-[#0F172A] tabular-nums">
                  {formatInr(referencedOrder.refundedAmount)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#64748B]">Delivered</dt>
                <dd className="text-[#0F172A] tabular-nums">
                  {formatShortDate(referencedOrder.deliveredAt)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#64748B]">Refund path</dt>
                <dd
                  className={`font-semibold ${
                    !referencedOrder.refundableEligible
                      ? 'text-[#B91C1C]'
                      : referencedOrder.price <= 1000
                        ? 'text-[#15803D]'
                        : 'text-[#B45309]'
                  }`}
                >
                  {!referencedOrder.refundableEligible
                    ? 'Ineligible'
                    : referencedOrder.price <= 1000
                      ? 'Automatic (≤ ₹1,000)'
                      : 'Human approval'}
                </dd>
              </div>
            </dl>

            <button
              type="button"
              onClick={() => onOpenOrder(referencedOrder.id)}
              className="w-full py-2 px-3 rounded-lg border border-[#E2E6EC] text-xs font-medium text-[#0F172A] hover:bg-[#F7F8FA] transition-colors cursor-pointer"
            >
              Open tracking & refund details
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-[#0F766E] shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-[#0F172A]">Refund control rule</h2>
                <p className="text-xs text-[#475569] mt-1 leading-relaxed">
                  Enforced directly by the backend before any refund payout is processed.
                </p>
              </div>
            </div>

            <div className="border-t border-[#E2E6EC] pt-4 flex flex-col gap-3 text-xs">
              <div className="flex items-baseline justify-between">
                <span className="text-[#475569]">Refund up to ₹1,000</span>
                <span className="font-semibold text-[#15803D]">Automatic</span>
              </div>
              <div className="flex items-baseline justify-between">
                <span className="text-[#475569]">Refund above ₹1,000</span>
                <span className="font-semibold text-[#B45309]">Human approval</span>
              </div>
              <div className="flex items-baseline justify-between">
                <span className="text-[#475569]">Return window</span>
                <span className="font-medium text-[#0F172A] tabular-nums">30 days</span>
              </div>
            </div>

            <div className="border-t border-[#E2E6EC] pt-4">
              <h3 className="text-xs font-semibold text-[#64748B] mb-2">Sample orders to test</h3>
              <ul className="flex flex-col gap-2 text-xs">
                {orders.slice(0, 5).map((o) => (
                  <li key={o.id}>
                    <button
                      type="button"
                      onClick={() => onOpenOrder(o.id)}
                      className="w-full flex items-center justify-between gap-2 py-1 text-left hover:text-[#0F766E] transition-colors cursor-pointer"
                    >
                      <span className="truncate font-medium text-[#0F172A]">
                        #{o.id} · {o.productName}
                      </span>
                      <span className="font-mono tabular-nums text-[#475569] shrink-0">
                        {formatInr(o.price)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

        <div className="mt-auto border-t border-[#E2E6EC] pt-4 text-xs text-[#64748B] flex flex-col gap-1">
          <span className="font-semibold text-[#475569]">Tools connected</span>
          <span className="font-mono text-[11px]">get_order · get_refund_policy</span>
          <span className="font-mono text-[11px]">issue_refund · escalate</span>
          <span className="mt-2">
            Have an open request?{' '}
            <span className={refundStatusTone('PENDING_APPROVAL')}>
              Admins review queued items in the console.
            </span>
          </span>
        </div>
      </aside>
    </div>
  );
}
