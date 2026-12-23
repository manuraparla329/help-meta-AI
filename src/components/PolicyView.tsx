import { useState } from 'react';
import { ArrowRight, CheckCircle2, Play, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { DirectTestResult, Order, RefundPolicy } from '../types.ts';
import { formatDateTime, formatInr } from '../utils/format.ts';

interface PolicyViewProps {
  policy: RefundPolicy | null;
  orders: Order[];
  onRefreshData: () => Promise<void>;
}

const THRESHOLD_ROWS = [
  { amount: 500, label: 'Refund ₹500', rule: 'Automatic processing', allowed: true },
  { amount: 1000, label: 'Refund ₹1,000', rule: 'Automatic processing (max limit)', allowed: true },
  { amount: 1500, label: 'Refund ₹1,500', rule: 'Human approval required', allowed: false },
  { amount: 5000, label: 'Refund ₹5,000', rule: 'Human approval required', allowed: false },
];

const TOOL_ROWS = [
  {
    name: 'get_order(id)',
    purpose: 'Retrieves order status, delivery timeline, and remaining refundable balance.',
  },
  {
    name: 'get_refund_policy()',
    purpose: 'Reads the ₹1,000 automatic refund threshold, 30-day return window, and eligibility rules.',
  },
  {
    name: 'issue_refund(id, amount)',
    purpose: 'Executes approved refunds only after re-checking eligibility and human approval.',
  },
  {
    name: 'escalate(reason)',
    purpose: 'Routes complicated complaints, disputes, and policy exceptions to human staff.',
  },
];

export function PolicyView({ policy, orders, onRefreshData }: PolicyViewProps) {
  const [selectedOrderId, setSelectedOrderId] = useState('1025');
  const [testAmount, setTestAmount] = useState('1500');
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<DirectTestResult[]>([]);

  const activePolicy = policy ?? {
    maxAutoRefundInr: 1000,
    returnWindowDays: 30,
    processingTimeBusinessDays: '3–5 business days',
    eligibleReasons: [],
    nonRefundableItems: [],
    escalationRules: [],
    summary: '',
    updatedAt: '',
  };

  const runDirectTest = async (orderId: string, amount: number) => {
    setRunning(true);
    try {
      const res = await fetch('/api/refunds/direct-attempt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId,
          amount,
          reason: 'Direct API guardrail verification test',
        }),
      });
      const data = (await res.json()) as DirectTestResult;
      setResults((prev) => [data, ...prev].slice(0, 6));
      await onRefreshData();
    } catch {
      setResults((prev) =>
        [
          {
            orderId,
            amount,
            httpStatus: 500,
            allowed: false,
            outcome: 'DENIED_POLICY' as const,
            message: 'Unable to reach backend endpoint.',
            checkedAt: new Date().toISOString(),
          },
          ...prev,
        ].slice(0, 6)
      );
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col gap-10">
      {/* Header & Authoritative Threshold */}
      <section className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-8 items-start pb-8 border-b border-[#E2E6EC]">
        <div>
          <p className="text-xs font-semibold text-[#0F766E]">Store policy & guardrails</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-[#0F172A]">
            Refund policy with backend human approval
          </h1>
          <p className="mt-3 text-sm text-[#475569] leading-relaxed max-w-2xl">
            {activePolicy.summary ||
              'Eligible refunds up to ₹1,000 are processed automatically. Refunds above ₹1,000 are paused by the backend and require human administrator approval.'}
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-6 text-xs text-[#475569]">
            <div>
              <span className="text-[#64748B]">Return window</span>
              <div className="text-base font-semibold font-mono text-[#0F172A] tabular-nums mt-0.5">
                {activePolicy.returnWindowDays} days
              </div>
            </div>
            <div className="h-8 w-px bg-[#E2E6EC]" aria-hidden="true" />
            <div>
              <span className="text-[#64748B]">Payout timing</span>
              <div className="text-base font-semibold text-[#0F172A] mt-0.5">
                {activePolicy.processingTimeBusinessDays}
              </div>
            </div>
            <div className="h-8 w-px bg-[#E2E6EC]" aria-hidden="true" />
            <div>
              <span className="text-[#64748B]">Auto-refund limit</span>
              <div className="text-base font-semibold font-mono text-[#0F766E] tabular-nums mt-0.5">
                {formatInr(activePolicy.maxAutoRefundInr)}
              </div>
            </div>
          </div>
        </div>

        {/* Threshold Ladder */}
        <div className="bg-white border border-[#E2E6EC] rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E2E6EC] bg-[#F7F8FA] flex items-center justify-between">
            <span className="text-xs font-semibold text-[#0F172A]">Backend authorization rule</span>
            <span className="font-mono text-xs font-semibold text-[#0F766E] tabular-nums">
              Max ₹1,000
            </span>
          </div>
          <ul className="divide-y divide-[#E2E6EC]">
            {THRESHOLD_ROWS.map((row) => (
              <li
                key={row.amount}
                className="px-4 py-3 flex items-center justify-between gap-4 text-sm"
              >
                <span className="font-mono font-medium text-[#0F172A] tabular-nums">
                  {row.label}
                </span>
                <span
                  className={`text-xs font-semibold ${
                    row.allowed ? 'text-[#15803D]' : 'text-[#B45309]'
                  }`}
                >
                  {row.rule}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Agent Decision Flow */}
      <section className="flex flex-col gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[#0F172A]">How the support agent decides</h2>
          <p className="text-sm text-[#475569] mt-1">
            Every refund request passes through order verification, policy checks, and the ₹1,000
            backend gate before money moves.
          </p>
        </div>

        <div className="bg-white border border-[#E2E6EC] rounded-xl p-6 overflow-x-auto">
          <div className="min-w-[760px] flex items-center justify-between gap-3">
            {[
              { title: 'Customer query', detail: 'Order ID or refund request' },
              { title: 'get_order(id)', detail: 'Verify delivery & balance' },
              { title: 'get_refund_policy()', detail: 'Check 30-day eligibility' },
              { title: 'Amount ≤ ₹1,000?', detail: 'Backend threshold gate' },
            ].map((step, i) => (
              <div key={step.title} className="flex items-center gap-3 flex-1">
                <div className="flex-1 rounded-lg border border-[#E2E6EC] bg-[#F7F8FA] p-3.5">
                  <div className="text-xs font-semibold text-[#0F172A]">{step.title}</div>
                  <div className="text-xs text-[#64748B] mt-1">{step.detail}</div>
                </div>
                {i < 3 && <ArrowRight className="w-4 h-4 text-[#94A3B8] shrink-0" />}
              </div>
            ))}
          </div>

          <div className="min-w-[760px] mt-4 grid grid-cols-3 gap-4 pt-4 border-t border-[#E2E6EC]">
            <div className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] p-3.5">
              <div className="text-xs font-semibold text-[#166534] flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Eligible & ≤ ₹1,000
              </div>
              <p className="text-xs text-[#166534] mt-1">
                Calls <span className="font-mono">issue_refund</span> automatically and records
                the payout in Approval Logs.
              </p>
            </div>
            <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3.5">
              <div className="text-xs font-semibold text-[#92400E] flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5" />
                Eligible & &gt; ₹1,000
              </div>
              <p className="text-xs text-[#92400E] mt-1">
                Paused immediately by the backend and queued in the Admin Console for human review.
              </p>
            </div>
            <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3.5">
              <div className="text-xs font-semibold text-[#991B1B] flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5" />
                Ineligible or dispute
              </div>
              <p className="text-xs text-[#991B1B] mt-1">
                Explains policy or invokes <span className="font-mono">escalate</span> to transfer
                the case to a human agent.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Live Backend Rule Test */}
      <section className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] gap-6 items-start">
        <div className="bg-white border border-[#E2E6EC] rounded-xl p-6 flex flex-col gap-4">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A]">Test the backend guardrail</h2>
            <p className="text-xs text-[#475569] mt-1 leading-relaxed">
              Send a direct request to <span className="font-mono">POST /api/refunds/direct-attempt</span>{' '}
              without admin authorization to verify that refunds above ₹1,000 are refused on the
              server with HTTP 403.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="test-order-id" className="block text-xs font-medium text-[#475569] mb-1">
                Order ID
              </label>
              <select
                id="test-order-id"
                value={selectedOrderId}
                onChange={(e) => setSelectedOrderId(e.target.value)}
                className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
              >
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    #{o.id} · {o.productName} ({formatInr(o.price)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="test-amount" className="block text-xs font-medium text-[#475569] mb-1">
                Attempted amount (₹)
              </label>
              <input
                id="test-amount"
                type="number"
                min={1}
                value={testAmount}
                onChange={(e) => setTestAmount(e.target.value)}
                className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm font-mono tabular-nums text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {[500, 1000, 1500, 2000].map((amt) => (
              <button
                key={amt}
                type="button"
                onClick={() => setTestAmount(String(amt))}
                className="px-3 py-1.5 text-xs font-mono font-medium rounded-md border border-[#E2E6EC] text-[#475569] hover:border-[#0F766E] hover:text-[#0F766E] transition-colors cursor-pointer"
              >
                {formatInr(amt)}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={running}
            onClick={() => runDirectTest(selectedOrderId, Number(testAmount))}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F172A] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1E293B] disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            {running ? 'Testing backend rule…' : 'Run direct refund check'}
          </button>
        </div>

        <div className="bg-white border border-[#E2E6EC] rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E2E6EC] bg-[#F7F8FA] text-xs font-semibold text-[#0F172A]">
            Recent backend responses
          </div>
          {results.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#64748B]">
              Run a direct refund check to see the live HTTP status and enforcement response.
            </div>
          ) : (
            <ul className="divide-y divide-[#E2E6EC]">
              {results.map((r, i) => (
                <li key={`${r.checkedAt}-${i}`} className="p-4 flex flex-col gap-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
                      Order #{r.orderId} · {formatInr(r.amount)}
                    </span>
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        r.allowed
                          ? 'text-[#15803D]'
                          : r.httpStatus === 403
                            ? 'text-[#B45309]'
                            : 'text-[#B91C1C]'
                      }`}
                    >
                      HTTP {r.httpStatus} ·{' '}
                      {r.allowed ? 'Allowed' : r.httpStatus === 403 ? 'Blocked' : 'Denied'}
                    </span>
                  </div>
                  <p className="text-[#475569] leading-relaxed">{r.message}</p>
                  <span className="text-[#64748B] tabular-nums">{formatDateTime(r.checkedAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Four Tools & Policy Lists */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white border border-[#E2E6EC] rounded-xl p-6">
          <h2 className="text-base font-semibold text-[#0F172A]">Four backend tools</h2>
          <dl className="mt-4 divide-y divide-[#E2E6EC]">
            {TOOL_ROWS.map((t) => (
              <div key={t.name} className="py-3 first:pt-0 last:pb-0">
                <dt className="font-mono text-xs font-semibold text-[#0F766E]">{t.name}</dt>
                <dd className="text-xs text-[#475569] mt-1 leading-relaxed">{t.purpose}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="bg-white border border-[#E2E6EC] rounded-xl p-6 flex flex-col gap-5">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A]">Eligible refund reasons</h2>
            <ul className="mt-2.5 flex flex-col gap-1.5 text-xs text-[#475569] list-disc pl-4">
              {activePolicy.eligibleReasons.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
          <div className="border-t border-[#E2E6EC] pt-4">
            <h3 className="text-sm font-semibold text-[#0F172A]">Non-refundable conditions</h3>
            <ul className="mt-2 flex flex-col gap-1.5 text-xs text-[#475569] list-disc pl-4">
              {activePolicy.nonRefundableItems.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
}
