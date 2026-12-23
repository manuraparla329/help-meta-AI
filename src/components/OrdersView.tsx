import { useEffect, useState } from 'react';
import { CheckCircle2, Circle, MessageSquare, Search, ShieldAlert } from 'lucide-react';
import type { Order, RefundRecord } from '../types.ts';
import {
  formatDateTime,
  formatInr,
  formatShortDate,
  orderStatusTone,
  refundStatusLabel,
  refundStatusTone,
} from '../utils/format.ts';
import { ProductVisual } from './ProductVisual.tsx';

interface OrdersViewProps {
  orders: Order[];
  refunds: RefundRecord[];
  selectedOrderId: string | null;
  onSelectOrder: (orderId: string) => void;
  onAskAgentAboutOrder: (order: Order) => void;
  onRefreshData: () => Promise<void>;
  onOpenAdmin: () => void;
}

const STATUS_FILTERS = ['All', 'Delivered', 'Shipped', 'Processing', 'Refund Pending', 'Refunded'];

export function OrdersView({
  orders,
  refunds,
  selectedOrderId,
  onSelectOrder,
  onAskAgentAboutOrder,
  onRefreshData,
  onOpenAdmin,
}: OrdersViewProps) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'paused' | 'error'; text: string } | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const filteredOrders = orders.filter((order) => {
    if (statusFilter !== 'All' && order.status !== statusFilter) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      order.id.toLowerCase().includes(q) ||
      order.productName.toLowerCase().includes(q) ||
      order.customerName.toLowerCase().includes(q) ||
      order.trackingNumber.toLowerCase().includes(q)
    );
  });

  const activeOrder =
    orders.find((o) => o.id === selectedOrderId) ?? filteredOrders[0] ?? orders[0] ?? null;

  useEffect(() => {
    if (activeOrder) {
      const remaining = Math.max(0, activeOrder.price - activeOrder.refundedAmount);
      setRefundAmount(remaining > 0 ? String(remaining) : '');
      setRefundReason('');
      setFeedback(null);
    }
  }, [activeOrder?.id]);

  const orderRefunds = activeOrder
    ? refunds.filter((r) => r.orderId === activeOrder.id)
    : [];

  const parsedAmount = Number(refundAmount);
  const exceedsLimit = Number.isFinite(parsedAmount) && parsedAmount > 1000;

  const handleRefundSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrder || submitting) return;
    setSubmitting(true);
    setFeedback(null);

    try {
      const res = await fetch('/api/refunds/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: activeOrder.id,
          amount: Number(refundAmount),
          reason: refundReason.trim() || 'Damaged or defective product',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Refund request could not be processed.' });
      } else if (data.status === 'PENDING_APPROVAL') {
        setFeedback({ type: 'paused', text: data.message });
      } else {
        setFeedback({ type: 'ok', text: data.message });
      }
      await onRefreshData();
    } catch {
      setFeedback({ type: 'error', text: 'Network error while submitting refund request.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelOrder = async () => {
    if (!activeOrder || cancelling) return;
    setCancelling(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/orders/${activeOrder.id}/cancel`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Order could not be cancelled.' });
      } else {
        setFeedback({ type: 'ok', text: data.message });
      }
      await onRefreshData();
    } catch {
      setFeedback({ type: 'error', text: 'Network error while cancelling order.' });
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[#E2E6EC]">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A]">Order tracking</h1>
          <p className="mt-1 text-sm text-[#475569]">
            Inspect shipment progress, verify return eligibility, or submit a refund request.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search order ID, product, customer…"
            className="w-full rounded-lg border border-[#CBD5E1] bg-white pl-9 pr-3 py-2 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
          />
        </div>
      </div>

      {/* Interactive Status Filter Controls */}
      <div className="mt-5 flex items-center gap-1 p-1 bg-[#EAEFF3] rounded-lg w-fit max-w-full overflow-x-auto">
        {STATUS_FILTERS.map((status) => (
          <button
            key={status}
            type="button"
            onClick={() => setStatusFilter(status)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              statusFilter === status
                ? 'bg-white text-[#0F172A] shadow-sm'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            {status}
          </button>
        ))}
      </div>

      {/* 2-Column Split */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] gap-6 items-start">
        {/* Orders List Table */}
        <div className="bg-white border border-[#E2E6EC] rounded-xl overflow-hidden">
          {filteredOrders.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-medium text-[#0F172A]">No matching orders found</p>
              <p className="text-xs text-[#64748B] mt-1">
                Try clearing your search query or switching status filter.
              </p>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setStatusFilter('All');
                }}
                className="mt-4 px-4 py-2 text-xs font-medium text-white bg-[#0F766E] rounded-lg hover:bg-[#0D625B] cursor-pointer"
              >
                Reset filters
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E2E6EC] bg-[#F7F8FA] text-xs font-semibold text-[#64748B]">
                    <th className="py-3 pl-4 pr-3">Order</th>
                    <th className="py-3 px-3">Customer</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 pl-3 pr-4 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E6EC]">
                  {filteredOrders.map((order) => {
                    const selected = activeOrder?.id === order.id;
                    return (
                      <tr
                        key={order.id}
                        onClick={() => onSelectOrder(order.id)}
                        className={`cursor-pointer transition-colors ${
                          selected ? 'bg-[#ECF7F6]' : 'hover:bg-[#F7F8FA]'
                        }`}
                      >
                        <td className="py-3 pl-4 pr-3">
                          <div className="flex items-center gap-3 min-w-[200px]">
                            <ProductVisual
                              src={order.imageUrl}
                              alt={order.productName}
                              category={order.category}
                              className="w-12 h-9"
                            />
                            <div className="min-w-0">
                              <div className="text-sm font-medium text-[#0F172A] truncate">
                                {order.productName}
                              </div>
                              <div className="text-xs text-[#64748B] font-mono tabular-nums">
                                #{order.id} · {formatShortDate(order.orderedAt)}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-xs text-[#475569] whitespace-nowrap">
                          <div>{order.customerName}</div>
                          <div className="text-[#64748B]">{order.shippingCity}</div>
                        </td>
                        <td className="py-3 px-3 text-xs font-semibold whitespace-nowrap">
                          <span className={orderStatusTone(order.status)}>{order.status}</span>
                        </td>
                        <td className="py-3 pl-3 pr-4 text-right text-sm font-mono font-medium text-[#0F172A] tabular-nums whitespace-nowrap">
                          {formatInr(order.price)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Selected Order Details + Tracking + Refund Form */}
        {activeOrder && (
          <div className="bg-white border border-[#E2E6EC] rounded-xl p-6 flex flex-col gap-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-xs text-[#64748B] font-mono tabular-nums">
                  Order #{activeOrder.id} · {activeOrder.paymentMethod}
                </div>
                <h2 className="text-lg font-semibold text-[#0F172A] mt-1">
                  {activeOrder.productName}
                </h2>
                <div className="text-xs text-[#475569] mt-1 flex items-center gap-2">
                  <span className={`font-semibold ${orderStatusTone(activeOrder.status)}`}>
                    {activeOrder.status}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{activeOrder.carrier}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{activeOrder.trackingNumber}</span>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-lg font-mono font-semibold text-[#0F172A] tabular-nums">
                  {formatInr(activeOrder.price)}
                </div>
                {activeOrder.refundedAmount > 0 && (
                  <div className="text-xs text-[#15803D] font-mono tabular-nums">
                    Refunded {formatInr(activeOrder.refundedAmount)}
                  </div>
                )}
              </div>
            </div>

            <ProductVisual
              src={activeOrder.imageUrl}
              alt={activeOrder.productName}
              category={activeOrder.category}
              className="w-full h-44"
            />

            {/* Shipment Timeline */}
            <div className="border-t border-[#E2E6EC] pt-5">
              <h3 className="text-xs font-semibold text-[#64748B] mb-3">Delivery timeline</h3>
              <ol className="flex flex-col gap-3">
                {activeOrder.trackingSteps.map((step, idx) => (
                  <li key={`${step.label}-${idx}`} className="flex items-start gap-3">
                    {step.completed ? (
                      <CheckCircle2 className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
                    ) : (
                      <Circle className="w-4 h-4 text-[#CBD5E1] shrink-0 mt-0.5" />
                    )}
                    <div className="flex-1 min-w-0 flex items-baseline justify-between gap-2 text-xs">
                      <div>
                        <span
                          className={`font-medium ${
                            step.completed ? 'text-[#0F172A]' : 'text-[#64748B]'
                          }`}
                        >
                          {step.label}
                        </span>
                        <span className="text-[#64748B] ml-1.5">· {step.location}</span>
                      </div>
                      <span className="text-[#64748B] tabular-nums shrink-0">
                        {formatShortDate(step.timestamp)}
                      </span>
                    </div>
                  </li>
                ))}
              </ol>
            </div>

            {/* Refund History for this Order */}
            {orderRefunds.length > 0 && (
              <div className="border-t border-[#E2E6EC] pt-5">
                <h3 className="text-xs font-semibold text-[#64748B] mb-3">Refund history</h3>
                <ul className="flex flex-col gap-2.5">
                  {orderRefunds.map((ref) => (
                    <li
                      key={ref.id}
                      className="rounded-lg bg-[#F7F8FA] border border-[#E2E6EC] p-3 text-xs flex flex-col gap-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`font-semibold ${refundStatusTone(ref.status)}`}>
                          {refundStatusLabel(ref.status)}
                        </span>
                        <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
                          {formatInr(ref.amount)}
                        </span>
                      </div>
                      <div className="text-[#475569]">{ref.reason}</div>
                      <div className="text-[#64748B] font-mono tabular-nums flex items-center justify-between gap-2">
                        <span>{ref.id}</span>
                        <span>{formatDateTime(ref.createdAt)}</span>
                      </div>
                      {ref.status === 'PENDING_APPROVAL' && (
                        <button
                          type="button"
                          onClick={onOpenAdmin}
                          className="mt-1 text-left font-medium text-[#0F766E] hover:underline cursor-pointer"
                        >
                          Review in Admin Console →
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Refund / Cancel Actions */}
            <div className="border-t border-[#E2E6EC] pt-5 flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onAskAgentAboutOrder(activeOrder)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F172A] text-white text-xs font-medium hover:bg-[#1E293B] transition-colors cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  Ask HelpMate AI about #{activeOrder.id}
                </button>
                {activeOrder.status === 'Processing' && (
                  <button
                    type="button"
                    disabled={cancelling}
                    onClick={handleCancelOrder}
                    className="px-4 py-2 rounded-lg border border-[#E2E6EC] text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2] disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    {cancelling ? 'Cancelling…' : 'Cancel order'}
                  </button>
                )}
              </div>

              {activeOrder.status !== 'Refunded' &&
                activeOrder.status !== 'Cancelled' &&
                activeOrder.price - activeOrder.refundedAmount > 0 && (
                  <form onSubmit={handleRefundSubmit} className="flex flex-col gap-3">
                    <h3 className="text-xs font-semibold text-[#64748B]">Request a refund</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="refund-amount-input"
                          className="block text-xs font-medium text-[#475569] mb-1"
                        >
                          Amount (₹)
                        </label>
                        <input
                          id="refund-amount-input"
                          type="number"
                          min={1}
                          max={activeOrder.price - activeOrder.refundedAmount}
                          value={refundAmount}
                          onChange={(e) => setRefundAmount(e.target.value)}
                          required
                          className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm font-mono tabular-nums text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                        />
                      </div>
                      <div className="flex items-end pb-2 text-xs">
                        {exceedsLimit ? (
                          <span className="font-medium text-[#B45309] flex items-center gap-1.5">
                            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                            Above ₹1,000 · Requires human approval
                          </span>
                        ) : (
                          <span className="font-medium text-[#15803D] flex items-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            ≤ ₹1,000 · Eligible for auto-refund
                          </span>
                        )}
                      </div>
                    </div>
                    <div>
                      <label
                        htmlFor="refund-reason-input"
                        className="block text-xs font-medium text-[#475569] mb-1"
                      >
                        Reason
                      </label>
                      <input
                        id="refund-reason-input"
                        type="text"
                        value={refundReason}
                        onChange={(e) => setRefundReason(e.target.value)}
                        placeholder="e.g., Damaged product received on delivery"
                        required
                        className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full sm:w-fit px-4 py-2 rounded-lg bg-[#0F766E] text-white text-sm font-medium hover:bg-[#0D625B] disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      {submitting
                        ? 'Checking policy…'
                        : exceedsLimit
                          ? 'Submit for human approval'
                          : 'Request automatic refund'}
                    </button>
                  </form>
                )}

              {feedback && (
                <div
                  role="status"
                  className={`rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed ${
                    feedback.type === 'ok'
                      ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#166534]'
                      : feedback.type === 'paused'
                        ? 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]'
                        : 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                  }`}
                >
                  {feedback.text}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
