import { useCallback, useEffect, useState } from 'react';
import { Menu, X } from 'lucide-react';
import type {
  AdminAuthStatus,
  AdminDashboardData,
  Conversation,
  Order,
  RefundPolicy,
  RefundRecord,
} from './types.ts';
import { AdminConsoleView } from './components/AdminConsoleView.tsx';
import { OrdersView } from './components/OrdersView.tsx';
import { PolicyView } from './components/PolicyView.tsx';
import {
  SupportDeskView,
  type ConversationSummary,
} from './components/SupportDeskView.tsx';

type ActiveView = 'support' | 'orders' | 'policy' | 'admin';

const NAV_ITEMS: Array<{ id: ActiveView; label: string }> = [
  { id: 'support', label: 'Support Desk' },
  { id: 'orders', label: 'Order Tracking' },
  { id: 'policy', label: 'Refund Policy' },
  { id: 'admin', label: 'Admin Console' },
];

export default function App() {
  const [view, setView] = useState<ActiveView>('support');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Storefront data
  const [policy, setPolicy] = useState<RefundPolicy | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [refunds, setRefunds] = useState<RefundRecord[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>('1025');

  // Chat state
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeConversation, setActiveConversation] = useState<Conversation | null>(null);
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  // Admin auth token strictly held in React memory (never persisted in localStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<AdminAuthStatus | null>(null);
  const [dashboard, setDashboard] = useState<AdminDashboardData | null>(null);
  const [adminLoading, setAdminLoading] = useState(false);

  const loadPublicData = useCallback(async () => {
    const [policyRes, ordersRes, refundsRes, convRes] = await Promise.all([
      fetch('/api/policy'),
      fetch('/api/orders'),
      fetch('/api/refunds'),
      fetch('/api/conversations'),
    ]);

    if (policyRes.ok) {
      const p = await policyRes.json();
      setPolicy(p.policy);
    }
    if (ordersRes.ok) {
      const o = await ordersRes.json();
      setOrders(o.orders);
    }
    if (refundsRes.ok) {
      const r = await refundsRes.json();
      setRefunds(r.refunds);
    }
    if (convRes.ok) {
      const c = await convRes.json();
      setConversations(c.conversations);
    }
  }, []);

  const loadAdminAuthStatus = useCallback(async (token: string | null) => {
    const res = await fetch('/api/admin/auth/status', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (res.ok) {
      const data = (await res.json()) as AdminAuthStatus;
      setAuthStatus(data);
      if (!data.authenticated && token) {
        setAuthToken(null);
        setDashboard(null);
      }
    }
  }, []);

  const loadAdminDashboard = useCallback(async (tokenOverride?: string | null) => {
    const token = tokenOverride !== undefined ? tokenOverride : authToken;
    if (!token) return;
    setAdminLoading(true);
    try {
      const res = await fetch('/api/admin/dashboard', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        setAuthToken(null);
        setDashboard(null);
        await loadAdminAuthStatus(null);
        return;
      }
      if (res.ok) {
        setDashboard((await res.json()) as AdminDashboardData);
      }
    } finally {
      setAdminLoading(false);
    }
  }, [authToken, loadAdminAuthStatus]);

  useEffect(() => {
    void loadPublicData();
    void loadAdminAuthStatus(null);
  }, [loadPublicData, loadAdminAuthStatus]);

  useEffect(() => {
    if (view === 'admin') {
      void loadAdminAuthStatus(authToken);
      if (authToken) {
        void loadAdminDashboard(authToken);
      }
    }
  }, [view, authToken, loadAdminAuthStatus, loadAdminDashboard]);

  const handleSelectConversation = async (id: string) => {
    setChatError(null);
    const res = await fetch(`/api/conversations/${id}`);
    if (res.ok) {
      const data = await res.json();
      setActiveConversation(data.conversation);
    }
  };

  const handleNewConversation = () => {
    setActiveConversation(null);
    setChatError(null);
    setView('support');
    setMobileMenuOpen(false);
  };

  const handleDeleteConversation = async (id: string) => {
    const res = await fetch(`/api/conversations/${id}`, { method: 'DELETE' });
    if (res.ok) {
      if (activeConversation?.id === id) setActiveConversation(null);
      await loadPublicData();
    }
  };

  const handleSendMessage = async (message: string) => {
    setSending(true);
    setChatError(null);
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message,
          conversationId: activeConversation?.id ?? null,
        }),
      });
      const data = await res.json();
      if (data.conversation) {
        setActiveConversation(data.conversation);
      }
      if (!res.ok) {
        setChatError(data.error || 'Could not reach the support agent.');
      }
      await loadPublicData();
      if (authToken) {
        void loadAdminDashboard(authToken);
      }
    } catch {
      setChatError('Network error while contacting the support agent.');
    } finally {
      setSending(false);
    }
  };

  const handleOpenOrder = (orderId: string) => {
    setSelectedOrderId(orderId);
    setView('orders');
    setMobileMenuOpen(false);
  };

  const handleAskAgentAboutOrder = (order: Order) => {
    setActiveConversation(null);
    setChatError(null);
    setView('support');
    void handleSendMessage(
      `Can you check the status and refund eligibility of my order #${order.id} (${order.productName}, ₹${order.price})?`
    );
  };

  const handleAuthSuccess = (token: string, admin: { name: string; email: string }) => {
    setAuthToken(token);
    setAuthStatus((prev) => ({
      configured: true,
      source: prev?.source === 'env' ? 'env' : 'claimed',
      authenticated: true,
      admin,
    }));
    void loadAdminDashboard(token);
  };

  const handleSignOut = async () => {
    if (authToken) {
      await fetch('/api/admin/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      });
    }
    setAuthToken(null);
    setDashboard(null);
    await loadAdminAuthStatus(null);
  };

  const navigate = (next: ActiveView) => {
    setView(next);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen flex flex-col app-colorful-bg text-[#0F172A]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 h-16 bg-white/85 backdrop-blur-md border-b border-white/70 shadow-xs px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => navigate('support')}
          className="text-lg font-bold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0 cursor-pointer"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          HelpMate AI
        </button>

        {/* Zone 2: 4 concise single-line text nav links */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-7 text-sm font-medium"
        >
          {NAV_ITEMS.map((item) => {
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`relative py-5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active ? 'text-[#0F172A]' : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {item.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 right-0 bottom-0 h-0.5 bg-[#0F766E]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="hidden md:flex items-center shrink-0">
          {view === 'admin' && authToken && authStatus?.authenticated ? (
            <button
              type="button"
              onClick={handleSignOut}
              className="px-4 py-2 text-xs font-medium text-[#0F172A] bg-white border border-[#CBD5E1] rounded-lg hover:bg-[#F7F8FA] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign out
            </button>
          ) : (
            <button
              type="button"
              onClick={handleNewConversation}
              className="px-4 py-2 text-xs font-medium text-white bg-[#0F766E] rounded-lg hover:bg-[#0D625B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              New chat
            </button>
          )}
        </div>

        {/* Mobile menu button */}
        <button
          type="button"
          aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          onClick={() => setMobileMenuOpen((open) => !open)}
          className="md:hidden p-2 text-[#0F172A] rounded-lg hover:bg-[#F1F4F7] cursor-pointer"
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </header>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden bg-white border-b border-[#E2E6EC] px-4 py-3 flex flex-col gap-1">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => navigate(item.id)}
              className={`text-left px-3 py-2.5 rounded-lg text-sm font-medium ${
                view === item.id
                  ? 'bg-[#ECF7F6] text-[#0F766E]'
                  : 'text-[#475569] hover:bg-[#F7F8FA]'
              }`}
            >
              {item.label}
            </button>
          ))}
          <div className="pt-2 mt-1 border-t border-[#E2E6EC]">
            {view === 'admin' && authToken && authStatus?.authenticated ? (
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full py-2.5 text-sm font-medium text-[#0F172A] border border-[#CBD5E1] rounded-lg"
              >
                Sign out
              </button>
            ) : (
              <button
                type="button"
                onClick={handleNewConversation}
                className="w-full py-2.5 text-sm font-medium text-white bg-[#0F766E] rounded-lg"
              >
                New chat
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 min-w-0">
        {view === 'support' && (
          <SupportDeskView
            conversations={conversations}
            activeConversation={activeConversation}
            orders={orders}
            sending={sending}
            chatError={chatError}
            onSelectConversation={handleSelectConversation}
            onNewConversation={handleNewConversation}
            onDeleteConversation={handleDeleteConversation}
            onSendMessage={handleSendMessage}
            onOpenOrder={handleOpenOrder}
            onOpenAdmin={() => navigate('admin')}
          />
        )}

        {view === 'orders' && (
          <OrdersView
            orders={orders}
            refunds={refunds}
            selectedOrderId={selectedOrderId}
            onSelectOrder={(id) => setSelectedOrderId(id)}
            onAskAgentAboutOrder={handleAskAgentAboutOrder}
            onRefreshData={loadPublicData}
            onOpenAdmin={() => navigate('admin')}
          />
        )}

        {view === 'policy' && (
          <PolicyView policy={policy} orders={orders} onRefreshData={loadPublicData} />
        )}

        {view === 'admin' && (
          <AdminConsoleView
            authStatus={authStatus}
            authToken={authToken}
            dashboard={dashboard}
            loading={adminLoading}
            onAuthSuccess={handleAuthSuccess}
            onRefreshDashboard={() => loadAdminDashboard(authToken)}
            onRefreshPublicData={loadPublicData}
          />
        )}
      </main>
    </div>
  );
}
