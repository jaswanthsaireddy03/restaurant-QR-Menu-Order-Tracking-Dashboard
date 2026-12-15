"use client";

import { useState, useCallback, useMemo, useEffect } from "react";
import { toast } from "sonner";
import { useLiveOrders } from "@/hooks/use-live-orders";
import { OrderCard } from "@/components/dashboard/order-card";
import { CompletedOrdersView } from "@/components/dashboard/completed-orders-view";
import { ConnectionBanner } from "@/components/dashboard/connection-banner";
import { CalendarAnalytics } from "@/components/dashboard/calendar-analytics";
import { Skeleton } from "@/components/ui/skeleton";
import {
  clearDashboardToken,
  dashboardFetch,
  getDashboardToken,
  setDashboardToken,
} from "@/lib/api";
import {
  computeNavCounts,
  computeScopedCounters,
  filterOrdersForTab,
  getTabScopedOrders,
} from "@/lib/order-filters";
import {
  formatCurrentSystemDateIST,
  getTodayIST,
} from "@/lib/date-utils";
import {
  Flame,
  UtensilsCrossed,
  Truck,
  Clock,
  CalendarDays,
  Package,
  Search,
  Volume2,
  VolumeX,
  Sun,
  Moon,
  RefreshCw,
  LogOut,
  Lock,
  Wifi,
  Radio,
  ArrowUpDown,
  CheckCircle2,
} from "lucide-react";
import {
  formatOrderNumberDisplay,
  type Order,
  type OrderStatus,
  type OrderType,
  type PaymentStatus,
  type UpdateOrderPayload,
} from "@/types/order";

type TabKey = "Delivery" | "Dine_in" | "Take_away" | "Completed" | "Analytics";

interface TabDef {
  key: TabKey;
  label: string;
  icon: typeof Truck;
  orderType?: OrderType;
  activeColor: string;
}

const TABS: TabDef[] = [
  {
    key: "Delivery",
    label: "Delivery",
    icon: Truck,
    orderType: "delivery",
    activeColor: "text-chili",
  },
  {
    key: "Dine_in",
    label: "Dine In",
    icon: UtensilsCrossed,
    orderType: "dine_in",
    activeColor: "text-gold",
  },
  {
    key: "Take_away",
    label: "Take Away",
    icon: Package,
    orderType: "take_away",
    activeColor: "text-takeaway",
  },
  {
    key: "Completed",
    label: "Completed",
    icon: CheckCircle2,
    activeColor: "text-emerald-400",
  },
  {
    key: "Analytics",
    label: "Analytics",
    icon: CalendarDays,
    activeColor: "text-blue-400",
  },
];

function playNotificationChime() {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.45);
  } catch {
    // Ignore autoplay restriction errors
  }
}

export default function DashboardPage() {
  const [authenticated, setAuthenticated] = useState(false);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [loginEmail, setLoginEmail] = useState("admin@chillilounge.com");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  const [todayIST, setTodayIST] = useState<string>(() => getTodayIST());
  const [todayDisplay, setTodayDisplay] = useState<string>(() => formatCurrentSystemDateIST());
  const [activeTab, setActiveTab] = useState<TabKey>("Delivery");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("active");
  const [dateFilter, setDateFilter] = useState<string>(() => getTodayIST());
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [darkMode, setDarkMode] = useState(true);

  useEffect(() => {
    const syncDate = () => {
      const currentIST = getTodayIST();
      setTodayDisplay(formatCurrentSystemDateIST());
      setTodayIST((prevToday) => {
        if (prevToday !== currentIST) {
          setDateFilter((prevFilter) =>
            prevFilter === prevToday ? currentIST : prevFilter
          );
          return currentIST;
        }
        return prevToday;
      });
    };
    syncDate();
    const timer = setInterval(syncDate, 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const html = document.documentElement;
    if (darkMode) html.classList.add("dark");
    else html.classList.remove("dark");
  }, [darkMode]);

  useEffect(() => {
    async function verify() {
      const token = getDashboardToken();
      if (!token) {
        setAuthenticated(false);
        setCheckingAuth(false);
        return;
      }
      try {
        const res = await dashboardFetch("/api/admin/me");
        if (res.ok) {
          setAuthenticated(true);
        } else {
          clearDashboardToken();
          setAuthenticated(false);
        }
      } catch {
        // Keep token if transient network error, let polling handle retry
        setAuthenticated(true);
      } finally {
        setCheckingAuth(false);
      }
    }
    verify();
  }, []);

  const handleNewOrder = useCallback(
    (order: Order) => {
      if (soundEnabled) {
        playNotificationChime();
      }
      const label =
        order.orderType === "take_away"
          ? "Take Away"
          : order.orderType === "dine_in"
            ? "Dine In"
            : "Delivery";

      toast(`${label} — ${formatOrderNumberDisplay(order)} (${order.orderNumber})`, {
        description: `${order.customerName}${order.tableNumber ? ` (Table ${order.tableNumber})` : ""} | ₹${order.totalAmount.toLocaleString("en-IN")}`,
        action: {
          label: "View",
          onClick: () => {
            if (order.orderType === "take_away") setActiveTab("Take_away");
            else if (order.orderType === "dine_in") setActiveTab("Dine_in");
            else setActiveTab("Delivery");
          },
        },
        duration: 6000,
      });
    },
    [soundEnabled]
  );

  const {
    orders,
    counts,
    isLoading,
    error,
    connectionMode,
    lastSyncTime,
    authExpired,
    refresh,
    updateOrderStatus,
    resyncOrder,
    editOrder,
    reopenOrder,
  } = useLiveOrders({
    authenticated,
    onNewOrder: handleNewOrder,
  });

  useEffect(() => {
    if (authExpired) {
      clearDashboardToken();
      setAuthenticated(false);
    }
  }, [authExpired]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoggingIn(true);
    try {
      const res = await dashboardFetch("/api/admin/login", {
        method: "POST",
        body: JSON.stringify({ email: loginEmail, password: loginPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.token) {
        setLoginError(data.error || "Invalid credentials");
      } else {
        setDashboardToken(data.token);
        setAuthenticated(true);
      }
    } catch {
      setLoginError("Could not reach Cloudflare Worker API");
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await dashboardFetch("/api/admin/logout", { method: "POST" }).catch(() => {});
    clearDashboardToken();
    setAuthenticated(false);
  };

  const handleStatusChange = useCallback(
    async (
      orderId: string,
      status: OrderStatus,
      paymentStatus?: PaymentStatus
    ) => {
      const target = orders.find((o) => o.id === orderId);
      const res = await updateOrderStatus(orderId, status, paymentStatus);
      if (res.ok) {
        if (status === "Completed") {
          const label = formatOrderNumberDisplay(target);
          toast.success(
            res.alreadyCompleted
              ? `Order ${label} was already completed`
              : `Order ${label} moved to Completed`
          );
        } else {
          toast.success(`Order updated to ${status}`);
        }
      } else {
        toast.error(res.error || "Failed to update order status");
      }
    },
    [orders, updateOrderStatus]
  );

  const handleResync = useCallback(
    async (orderId: string) => {
      const res = await resyncOrder(orderId);
      if (res.ok) {
        toast.success("Synced to Google Sheets");
      } else {
        toast.error(res.error || "Google Sheets sync failed");
      }
    },
    [resyncOrder]
  );

  const handleEditOrder = useCallback(
    async (orderId: string, payload: UpdateOrderPayload) => {
      const res = await editOrder(orderId, payload);
      if (res.ok && res.order) {
        toast.success(`Order ${formatOrderNumberDisplay(res.order)} updated successfully`);
      } else {
        toast.error(res.error || "Failed to update order");
      }
      return res;
    },
    [editOrder]
  );

  const handleReopenOrder = useCallback(
    async (
      orderId: string,
      targetStatus: "New" | "Accepted" | "Preparing" | "Ready" | "Out for Delivery" = "Preparing"
    ) => {
      const res = await reopenOrder(orderId, targetStatus);
      if (res.ok && res.order) {
        const typeLabel =
          res.order.orderType === "take_away"
            ? "Take Away"
            : res.order.orderType === "dine_in"
              ? "Dine In"
              : "Delivery";
        const nextTab: TabKey =
          res.order.orderType === "take_away"
            ? "Take_away"
            : res.order.orderType === "dine_in"
              ? "Dine_in"
              : "Delivery";
        toast.success(
          `Order ${formatOrderNumberDisplay(res.order)} reopened and moved to ${typeLabel}`,
          {
            action: {
              label: "View",
              onClick: () => setActiveTab(nextTab),
            },
          }
        );
      } else {
        toast.error(res.error || "Failed to reopen order");
      }
      return res;
    },
    [reopenOrder]
  );

  const activeTabDef = TABS.find((t) => t.key === activeTab);

  // Date-scoped top navigation counts (Delivery, Dine In, Take Away active + Completed)
  const navCounts = useMemo(
    () => computeNavCounts(orders, dateFilter),
    [orders, dateFilter]
  );

  // Scoped orders for current tab + selected date (Delivery / Dine In / Take Away)
  const tabScopedOrders = useMemo(
    () => getTabScopedOrders(orders, activeTabDef?.orderType, dateFilter),
    [orders, activeTabDef?.orderType, dateFilter]
  );

  // Dynamic counters: strictly scoped to the currently selected order type tab & date
  const scopedCounters = useMemo(() => {
    const source =
      activeTab === "Analytics" || activeTab === "Completed"
        ? getTabScopedOrders(orders, undefined, dateFilter)
        : tabScopedOrders;
    return computeScopedCounters(source);
  }, [activeTab, orders, tabScopedOrders, dateFilter]);

  const filteredOrders = useMemo(
    () =>
      filterOrdersForTab(tabScopedOrders, {
        statusFilter,
        dateFilter,
        searchQuery,
        sortOrder,
      }),
    [tabScopedOrders, statusFilter, dateFilter, searchQuery, sortOrder]
  );

  const handleTabSelect = useCallback((key: TabKey) => {
    setActiveTab(key);
    setStatusFilter("active");
  }, []);

  if (checkingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-charcoal">
        <RefreshCw className="w-6 h-6 text-gold animate-spin" />
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-charcoal px-4">
        <div className="w-full max-w-sm rounded-2xl bg-charcoal-light border border-cream/10 p-6 shadow-xl">
          <div className="flex flex-col items-center mb-6 text-center">
            <div className="w-14 h-14 rounded-2xl bg-chili/15 border border-chili/30 flex items-center justify-center mb-3">
              <Flame className="w-7 h-7 text-chili" />
            </div>
            <h1 className="text-xl font-bold text-cream">Dine Devine Staff Login</h1>
            <p className="text-xs text-cream-muted mt-1">
              Sign in to access live kitchen &amp; delivery orders
            </p>
          </div>
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="text-xs font-semibold text-cream-muted block mb-1.5">
                Staff / Admin Email
              </label>
              <input
                type="email"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                required
                className="w-full h-10 rounded-lg bg-charcoal border border-cream/15 px-3 text-sm text-cream focus:outline-none focus:border-gold"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-cream-muted block mb-1.5">
                Password
              </label>
              <input
                type="password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="Enter password"
                required
                className="w-full h-10 rounded-lg bg-charcoal border border-cream/15 px-3 text-sm text-cream focus:outline-none focus:border-gold"
              />
            </div>
            {loginError && (
              <p className="text-xs text-chili bg-chili/10 border border-chili/30 rounded-lg px-3 py-2">
                {loginError}
              </p>
            )}
            <button
              type="submit"
              disabled={loggingIn}
              className="w-full h-11 rounded-xl bg-chili hover:bg-chili/90 text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Lock className="w-4 h-4" />
              {loggingIn ? "Signing in..." : "Sign In"}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-charcoal transition-colors">
      <ConnectionBanner message={error} />

      {/* Header */}
      <header className="sticky top-0 z-30 bg-charcoal/95 backdrop-blur-md border-b border-cream/10">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center justify-between py-2.5 sm:py-0 sm:h-20 gap-x-3 gap-y-2">
            <div className="flex items-center gap-3">
              <div className="flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-chili/20 border border-chili/30 shrink-0">
                <Flame className="w-5 h-5 text-chili" />
              </div>
              <div>
                <h1 className="text-lg sm:text-xl font-bold text-cream leading-tight">
                  Dine Devine
                </h1>
                <p className="text-xs text-cream-muted hidden sm:block">
                  Live Orders Tracking Dashboard
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 sm:gap-3">
              {todayDisplay && (
                <div
                  data-testid="dashboard-current-date"
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-charcoal-light border border-cream/10 text-xs font-semibold text-cream"
                >
                  <CalendarDays className="w-3.5 h-3.5 text-gold shrink-0" />
                  <span className="whitespace-nowrap">{todayDisplay}</span>
                </div>
              )}

              {lastSyncTime && (
                <div className="hidden lg:flex items-center gap-1.5 text-xs text-cream-muted">
                  <Clock className="w-3.5 h-3.5" />
                  <span>
                    {lastSyncTime.toLocaleTimeString("en-IN", {
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                      hour12: false,
                    })}
                  </span>
                </div>
              )}

              {/* WebSocket / Polling status pill */}
              <div
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border text-[11px] font-semibold uppercase tracking-wider ${
                  connectionMode === "websocket"
                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
                    : "bg-amber-500/10 border-amber-500/30 text-amber-400"
                }`}
              >
                {connectionMode === "websocket" ? (
                  <>
                    <Wifi className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Live WS</span>
                  </>
                ) : (
                  <>
                    <Radio className="w-3.5 h-3.5 animate-pulse" />
                    <span className="hidden sm:inline">Polling</span>
                  </>
                )}
              </div>

              {/* Sound toggle */}
              <button
                type="button"
                onClick={() => setSoundEnabled((v) => !v)}
                title={soundEnabled ? "Mute new-order chime" : "Enable new-order chime"}
                className="p-2 rounded-lg bg-charcoal-light border border-cream/10 text-cream-muted hover:text-cream cursor-pointer"
              >
                {soundEnabled ? (
                  <Volume2 className="w-4 h-4 text-gold" />
                ) : (
                  <VolumeX className="w-4 h-4" />
                )}
              </button>

              {/* Theme toggle */}
              <button
                type="button"
                onClick={() => setDarkMode((v) => !v)}
                title={darkMode ? "Switch to Light Mode" : "Switch to Dark Mode"}
                className="p-2 rounded-lg bg-charcoal-light border border-cream/10 text-cream-muted hover:text-cream cursor-pointer"
              >
                {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>

              {/* Manual Refresh */}
              <button
                type="button"
                onClick={() => refresh()}
                title="Refresh orders"
                className="p-2 rounded-lg bg-charcoal-light border border-cream/10 text-cream-muted hover:text-cream cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
              </button>

              {/* Logout */}
              <button
                type="button"
                onClick={handleLogout}
                title="Sign out"
                className="p-2 rounded-lg bg-charcoal-light border border-cream/10 text-cream-muted hover:text-chili cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {/* Order Type Tabs */}
        <div className="flex items-center justify-center mb-6 overflow-x-auto pb-1">
          <div className="inline-flex items-center bg-charcoal-light rounded-xl p-1 border border-cream/10">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.key;
              const badgeCount = tab.orderType
                ? navCounts.activeByType[tab.orderType]
                : tab.key === "Completed"
                  ? navCounts.completed
                  : null;

              return (
                <button
                  key={tab.key}
                  onClick={() => handleTabSelect(tab.key)}
                  className={`flex items-center gap-2 px-3 sm:px-5 py-2.5 rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                    isActive
                      ? "bg-charcoal-lighter text-cream shadow border border-cream/10"
                      : "text-cream-muted hover:text-cream"
                  }`}
                >
                  <Icon className={`w-4 h-4 ${isActive ? tab.activeColor : ""}`} />
                  <span className="whitespace-nowrap">{tab.label}</span>
                  {badgeCount !== null && (
                    <span
                      className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-extrabold ${
                        tab.key === "Completed"
                          ? badgeCount > 0
                            ? "bg-emerald-600 text-white"
                            : "bg-charcoal text-cream-muted"
                          : badgeCount > 0
                            ? "bg-chili text-white"
                            : "bg-charcoal text-cream-muted"
                      }`}
                    >
                      {badgeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {activeTab === "Analytics" ? (
          <CalendarAnalytics orders={orders} />
        ) : activeTab === "Completed" ? (
          <CompletedOrdersView
            orders={orders}
            onResync={handleResync}
            onEditOrder={handleEditOrder}
            onReopenOrder={handleReopenOrder}
            dateFilter={dateFilter}
            onDateFilterChange={setDateFilter}
            todayIST={todayIST}
          />
        ) : (
          <>
            {/* Status Counters — central Completed module holds completed orders; active modules show active/cancelled counts only */}
            <div
              className={`grid grid-cols-2 sm:grid-cols-3 ${
                activeTab === "Delivery" ? "lg:grid-cols-5" : "lg:grid-cols-4"
              } gap-2.5 sm:gap-3 mb-6`}
            >
              {(
                [
                  { label: "New Orders", status: "New", count: scopedCounters.New, accent: "text-chili border-chili/25" },
                  { label: "Preparing", status: "Preparing", count: scopedCounters.Preparing, accent: "text-gold border-gold/25" },
                  { label: "Ready", status: "Ready", count: scopedCounters.Ready, accent: "text-emerald-400 border-emerald-500/25" },
                  ...(activeTab === "Delivery"
                    ? [
                        {
                          label: "Out for Delivery",
                          status: "Out for Delivery",
                          count: scopedCounters["Out for Delivery"],
                          accent: "text-orange-400 border-orange-500/25",
                        } as const,
                      ]
                    : []),
                  { label: "Cancelled", status: "Cancelled", count: scopedCounters.Cancelled, accent: "text-red-400 border-red-500/20" },
                ] as const
              ).map((c) => {
                const selected = statusFilter === c.status;
                return (
                  <button
                    key={c.status}
                    type="button"
                    onClick={() => setStatusFilter(selected ? "active" : c.status)}
                    className={`text-left rounded-xl bg-charcoal-light border p-3.5 transition-all cursor-pointer ${
                      selected ? "ring-2 ring-gold" : c.accent
                    }`}
                  >
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-cream-muted block">
                      {c.label}
                    </span>
                    <span className={`text-2xl font-extrabold mt-1 block ${c.accent.split(" ")[0]}`}>
                      {c.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Search + Status + Date + Sort Toolbar */}
            <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3 mb-6">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-cream-muted absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by Order # (DL-001, DI-001, TA-001), Order ID, Customer Name, Phone or Table..."
                  className="w-full h-10 pl-9 pr-3 rounded-xl bg-charcoal-light border border-cream/10 text-sm text-cream placeholder:text-cream-muted/60 focus:outline-none focus:border-gold"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter by status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="h-10 rounded-xl bg-charcoal-light border border-cream/10 px-3 text-xs font-semibold text-cream focus:outline-none focus:border-gold"
                >
                  <option value="active">Active Orders</option>
                  <option value="New">New</option>
                  <option value="Accepted">Accepted</option>
                  <option value="Preparing">Preparing</option>
                  <option value="Ready">Ready</option>
                  {activeTab === "Delivery" && (
                    <option value="Out for Delivery">Out for Delivery</option>
                  )}
                  <option value="Cancelled">Cancelled</option>
                </select>

                <button
                  type="button"
                  onClick={() => setDateFilter(todayIST)}
                  className={`h-10 px-3 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                    dateFilter === todayIST
                      ? "bg-gold/15 border-gold/40 text-gold"
                      : "bg-charcoal-light border-cream/10 text-cream-muted hover:text-cream"
                  }`}
                >
                  Today
                </button>

                <input
                  type="date"
                  aria-label="Filter by date"
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value)}
                  className="h-10 rounded-xl bg-charcoal-light border border-cream/10 px-3 text-xs font-semibold text-cream focus:outline-none focus:border-gold"
                />

                <button
                  type="button"
                  onClick={() => setDateFilter("")}
                  className={`h-10 px-3 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                    dateFilter === ""
                      ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-400"
                      : "bg-charcoal-light border-cream/10 text-cream-muted hover:text-cream"
                  }`}
                >
                  All Dates
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setSortOrder((s) => (s === "newest" ? "oldest" : "newest"))
                  }
                  className="h-10 px-3 rounded-xl bg-charcoal-light border border-cream/10 text-xs font-semibold text-cream inline-flex items-center gap-1.5 cursor-pointer hover:border-cream/25"
                >
                  <ArrowUpDown className="w-3.5 h-3.5 text-gold" />
                  {sortOrder === "newest" ? "Newest First" : "Oldest First"}
                </button>
              </div>
            </div>

            {/* Loading / Orders Grid */}
            {isLoading ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                {Array.from({ length: 6 }).map((_, i) => (
                  <Skeleton key={i} className="h-64 rounded-xl bg-charcoal-light" />
                ))}
              </div>
            ) : filteredOrders.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                {filteredOrders.map((order) => (
                  <OrderCard
                    key={order.id}
                    order={order}
                    onStatusChange={handleStatusChange}
                    onResync={handleResync}
                  />
                ))}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-20 text-center rounded-2xl bg-charcoal-light/40 border border-cream/5">
                <Flame className="w-8 h-8 text-cream-muted mb-3" />
                <h3 className="text-base font-semibold text-cream">
                  No matching {activeTabDef?.label} orders
                </h3>
                <p className="text-xs text-cream-muted mt-1 max-w-sm">
                  New orders will appear here automatically via real-time WebSocket updates.
                </p>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
