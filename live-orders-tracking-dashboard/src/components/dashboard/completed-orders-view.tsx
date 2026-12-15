"use client";

import { useMemo, useState } from "react";
import { formatOrderNumberDisplay, type Order, type OrderType, type PaymentStatus, type UpdateOrderPayload } from "@/types/order";
import { matchesOrderSearch } from "@/lib/order-filters";
import { formatISTDateShort, formatOrderTimestampIST, getTodayIST } from "@/lib/date-utils";
import { EditOrderModal } from "@/components/dashboard/edit-order-modal";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  CheckCircle2,
  Search,
  Truck,
  UtensilsCrossed,
  Package,
  IndianRupee,
  Clock,
  User,
  Phone,
  Armchair,
  MapPin,
  ArrowUpDown,
  Eye,
  RefreshCw,
  AlertTriangle,
  LayoutGrid,
  MessageSquare,
  Pencil,
  RotateCcw,
  History,
} from "lucide-react";

interface CompletedOrdersViewProps {
  orders: Order[];
  onResync: (orderId: string) => Promise<void>;
  onEditOrder: (
    orderId: string,
    payload: UpdateOrderPayload
  ) => Promise<{ ok: boolean; error?: string }>;
  onReopenOrder: (
    orderId: string,
    targetStatus?: "New" | "Accepted" | "Preparing" | "Ready" | "Out for Delivery"
  ) => Promise<{ ok: boolean; error?: string }>;
  initialTypeFilter?: "all" | OrderType;
  dateFilter: string;
  onDateFilterChange: (date: string) => void;
  todayIST?: string;
}

export function CompletedOrdersView({
  orders,
  onResync,
  onEditOrder,
  onReopenOrder,
  initialTypeFilter = "all",
  dateFilter,
  onDateFilterChange,
  todayIST,
}: CompletedOrdersViewProps) {
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | OrderType>(initialTypeFilter);
  const [paymentFilter, setPaymentFilter] = useState<"all" | PaymentStatus>("all");
  const [sortDir, setSortDir] = useState<"newest" | "oldest">("newest");
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [reopenTarget, setReopenTarget] = useState<Order | null>(null);
  const [reopening, setReopening] = useState(false);
  const [resyncingId, setResyncingId] = useState<string | null>(null);

  const resolvedToday = todayIST || getTodayIST();
  const isTodaySelected = dateFilter === resolvedToday;
  const isAllDates = dateFilter === "";
  const activeScopeLabel = isAllDates
    ? "All Dates"
    : isTodaySelected
      ? `Today · ${formatISTDateShort(resolvedToday)}`
      : formatISTDateShort(dateFilter);

  const completedAll = useMemo(
    () =>
      orders.filter((o) => {
        if (o.orderStatus !== "Completed") return false;
        if (dateFilter && (o.completedDate || o.orderDate) !== dateFilter) {
          return false;
        }
        return true;
      }),
    [orders, dateFilter]
  );

  const typeCounts = useMemo(() => {
    const c = { all: completedAll.length, delivery: 0, dine_in: 0, take_away: 0 };
    for (const o of completedAll) {
      c[o.orderType]++;
    }
    return c;
  }, [completedAll]);

  const filtered = useMemo(() => {
    const list = completedAll.filter((o) => {
      if (typeFilter !== "all" && o.orderType !== typeFilter) return false;
      if (paymentFilter !== "all" && o.paymentStatus !== paymentFilter) return false;
      if (dateFilter) {
        const d = o.completedDate || o.orderDate;
        if (d !== dateFilter) return false;
      }
      return matchesOrderSearch(o, search);
    });

    return list.sort((a, b) => {
      const timeA = a.completedAt || a.updatedAt || a.createdAt;
      const timeB = b.completedAt || b.updatedAt || b.createdAt;
      const cmp = timeA.localeCompare(timeB);
      return sortDir === "newest" ? -cmp : cmp;
    });
  }, [completedAll, typeFilter, paymentFilter, dateFilter, search, sortDir]);

  const totalRevenue = useMemo(
    () => filtered.reduce((sum, o) => sum + o.totalAmount, 0),
    [filtered]
  );

  const handleResync = async (id: string) => {
    setResyncingId(id);
    try {
      await onResync(id);
    } finally {
      setResyncingId(null);
    }
  };

  const handleConfirmReopen = async () => {
    if (!reopenTarget || reopening) return;
    setReopening(true);
    try {
      const res = await onReopenOrder(reopenTarget.id, "Preparing");
      if (res.ok) {
        if (selectedOrder?.id === reopenTarget.id) {
          setSelectedOrder(null);
        }
        setReopenTarget(null);
      }
    } finally {
      setReopening(false);
    }
  };

  const TYPE_PILLS: Array<{
    key: "all" | OrderType;
    label: string;
    icon: typeof Truck;
    color?: string;
  }> = [
    { key: "all", label: "All", icon: LayoutGrid },
    { key: "delivery", label: "Delivery", icon: Truck, color: "text-chili" },
    { key: "dine_in", label: "Dine In", icon: UtensilsCrossed, color: "text-gold" },
    { key: "take_away", label: "Take Away", icon: Package, color: "text-takeaway" },
  ];

  return (
    <div className="space-y-6">
      {/* Summary Header Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="rounded-xl bg-charcoal-light border border-emerald-500/25 p-4 sm:p-5 flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-cream-muted block">
              Total Completed Orders ({activeScopeLabel})
            </span>
            <span className="text-3xl font-extrabold text-emerald-400 mt-1 block tabular-nums">
              {filtered.length}
            </span>
          </div>
          <div className="w-11 h-11 rounded-xl bg-emerald-500/15 flex items-center justify-center">
            <CheckCircle2 className="w-6 h-6 text-emerald-400" />
          </div>
        </div>

        <div className="rounded-xl bg-charcoal-light border border-gold/25 p-4 sm:p-5 flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-cream-muted block">
              Total Completed Revenue ({activeScopeLabel})
            </span>
            <span className="text-3xl font-extrabold text-gold mt-1 flex items-center tabular-nums">
              <IndianRupee className="w-6 h-6 mr-0.5" />
              {totalRevenue.toLocaleString("en-IN")}
            </span>
          </div>
          <div className="w-11 h-11 rounded-xl bg-gold/15 flex items-center justify-center">
            <IndianRupee className="w-6 h-6 text-gold" />
          </div>
        </div>
      </div>

      {/* Type Filter Pills */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {TYPE_PILLS.map((pill) => {
          const Icon = pill.icon;
          const active = typeFilter === pill.key;
          return (
            <button
              key={pill.key}
              type="button"
              onClick={() => setTypeFilter(pill.key)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors shrink-0 cursor-pointer ${
                active
                  ? "bg-cream/10 text-cream border-cream/20"
                  : "bg-charcoal-light text-cream-muted border-cream/5 hover:text-cream"
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${pill.color || ""}`} />
              <span>{pill.label}</span>
              <span className="text-[11px] opacity-80">({typeCounts[pill.key]})</span>
            </button>
          );
        })}
      </div>

      {/* Search + Date + Payment + Sort */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-cream-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Order # (TA-001, DI-001, DL-001), Order ID (DLV-1), or Customer Name..."
            className="w-full h-10 pl-9 pr-3 rounded-xl bg-charcoal-light border border-cream/10 text-sm text-cream placeholder:text-cream-muted/60 focus:outline-none focus:border-gold"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by payment status"
            value={paymentFilter}
            onChange={(e) =>
              setPaymentFilter(e.target.value as "all" | PaymentStatus)
            }
            className="h-10 rounded-xl bg-charcoal-light border border-cream/10 px-3 text-xs font-semibold text-cream focus:outline-none focus:border-gold"
          >
            <option value="all">All Payments</option>
            <option value="Paid">Paid</option>
            <option value="Pending">Pending</option>
            <option value="Failed">Failed</option>
            <option value="Refunded">Refunded</option>
          </select>

          <button
            type="button"
            onClick={() => onDateFilterChange(resolvedToday)}
            className={`h-10 px-3 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
              isTodaySelected
                ? "bg-gold/15 border-gold/40 text-gold"
                : "bg-charcoal-light border-cream/10 text-cream-muted hover:text-cream"
            }`}
          >
            Today
          </button>

          <input
            type="date"
            aria-label="Filter completed orders by date"
            value={dateFilter}
            onChange={(e) => onDateFilterChange(e.target.value)}
            className="h-10 rounded-xl bg-charcoal-light border border-cream/10 px-3 text-xs font-semibold text-cream focus:outline-none focus:border-gold"
          />

          <button
            type="button"
            onClick={() => onDateFilterChange("")}
            className={`h-10 px-3 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
              isAllDates
                ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-400"
                : "bg-charcoal-light border-cream/10 text-cream-muted hover:text-cream"
            }`}
          >
            All Dates
          </button>

          <button
            type="button"
            onClick={() => setSortDir((s) => (s === "newest" ? "oldest" : "newest"))}
            className="h-10 px-3 rounded-xl bg-charcoal-light border border-cream/10 text-xs font-semibold text-cream inline-flex items-center gap-1.5 cursor-pointer hover:border-cream/25"
          >
            <ArrowUpDown className="w-3.5 h-3.5 text-gold" />
            {sortDir === "newest" ? "Newest Completed" : "Oldest Completed"}
          </button>
        </div>
      </div>

      {/* Completed Orders Grid */}
      {filtered.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          {filtered.map((order) => {
            const isTakeAway = order.orderType === "take_away";
            const isDineIn = order.orderType === "dine_in";
            const typeBadge = isTakeAway
              ? "bg-takeaway/15 text-takeaway border-takeaway/30"
              : isDineIn
                ? "bg-gold/15 text-gold border-gold/30"
                : "bg-chili/15 text-chili border-chili/30";

            return (
              <div
                key={order.id}
                className="rounded-xl border border-cream/10 border-l-4 border-l-emerald-500/80 bg-charcoal-light p-5 flex flex-col gap-3"
              >
                {/* Header */}
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-2xl font-extrabold tracking-tight leading-none text-cream whitespace-nowrap">
                        {formatOrderNumberDisplay(order)}
                      </span>
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                        Completed
                      </span>
                    </div>
                    <p className="text-[11px] font-mono text-cream-muted mt-1">
                      ID: {order.orderNumber}
                    </p>
                  </div>

                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold uppercase border shrink-0 ${typeBadge}`}
                  >
                    {isTakeAway ? (
                      <>
                        <Package className="w-3 h-3" />
                        Take Away
                      </>
                    ) : isDineIn ? (
                      <>
                        <UtensilsCrossed className="w-3 h-3" />
                        Dine In
                      </>
                    ) : (
                      <>
                        <Truck className="w-3 h-3" />
                        Delivery
                      </>
                    )}
                  </span>
                </div>

                {/* Customer & Location */}
                <div className="space-y-1 text-xs">
                  <div className="flex items-center gap-2 text-cream">
                    <User className="w-3.5 h-3.5 text-cream-muted shrink-0" />
                    <span className="font-semibold truncate">{order.customerName}</span>
                  </div>
                  {order.phoneNumber && (
                    <div className="flex items-center gap-2 text-cream-muted font-mono">
                      <Phone className="w-3.5 h-3.5 shrink-0" />
                      <span>{order.phoneNumber}</span>
                    </div>
                  )}
                  {isDineIn && order.tableNumber && (
                    <div className="flex items-center gap-2 text-gold font-semibold">
                      <Armchair className="w-3.5 h-3.5 shrink-0" />
                      <span>Table {order.tableNumber}</span>
                    </div>
                  )}
                  {order.orderType === "delivery" && order.deliveryAddress && (
                    <div className="flex items-start gap-2 text-cream/80">
                      <MapPin className="w-3.5 h-3.5 text-chili shrink-0 mt-0.5" />
                      <span className="line-clamp-2">
                        {order.deliveryAddress}
                        {order.deliveryPincode ? ` (${order.deliveryPincode})` : ""}
                      </span>
                    </div>
                  )}
                </div>

                {/* Items */}
                <div className="border-t border-cream/10 pt-2.5 flex-1">
                  <ul className="space-y-1">
                    {order.items.map((item, idx) => (
                      <li key={item.id ?? idx} className="flex items-start justify-between text-xs gap-2">
                        <span className="text-cream/90 min-w-0">
                          <span className="font-bold text-gold mr-1.5">{item.quantity}x</span>
                          <span>{item.name}</span>
                          {item.customizations && (
                            <span className="block text-[11px] text-cream-muted pl-5">
                              {item.customizations}
                            </span>
                          )}
                        </span>
                        <span className="text-cream-muted font-mono ml-2 shrink-0">₹{item.subtotal}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Timestamps */}
                <div className="border-t border-cream/10 pt-2.5 text-[11px] text-cream-muted space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1 shrink-0">
                      <Clock className="w-3 h-3" /> Ordered:
                    </span>
                    <span className="text-cream/85 text-right">
                      {formatOrderTimestampIST({
                        iso: order.createdAt,
                        date: order.orderDate,
                        time: order.orderTime,
                      })}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1 text-emerald-400 shrink-0">
                      <CheckCircle2 className="w-3 h-3" /> Completed:
                    </span>
                    <span className="text-emerald-400 text-right font-medium">
                      {formatOrderTimestampIST({
                        iso: order.completedAt,
                        date: order.completedDate,
                        time: order.completedTime,
                      })}
                    </span>
                  </div>
                </div>

                {/* Total + Payment + Actions */}
                <div className="border-t border-cream/10 pt-3 flex items-center justify-between gap-2">
                  <div>
                    <span className="text-lg font-extrabold text-gold flex items-center tabular-nums">
                      <IndianRupee className="w-4 h-4 mr-0.5" />
                      {order.totalAmount.toLocaleString("en-IN")}
                    </span>
                    <span
                      className={`text-[10px] font-bold uppercase ${
                        order.paymentStatus === "Paid"
                          ? "text-emerald-400"
                          : "text-amber-400"
                      }`}
                    >
                      {order.paymentMethod} &middot; {order.paymentStatus}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap justify-end">
                    {order.sheetsSyncStatus !== "synced" && (
                      <button
                        type="button"
                        onClick={() => handleResync(order.id)}
                        disabled={resyncingId === order.id}
                        className="h-8 px-2.5 rounded-lg bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        {order.sheetsSyncStatus === "failed" ? (
                          <AlertTriangle className="w-3 h-3" />
                        ) : (
                          <RefreshCw className="w-3 h-3 animate-spin" />
                        )}
                        Sync
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setEditingOrder(order)}
                      className="h-8 px-2.5 rounded-lg bg-charcoal-lighter hover:bg-cream/15 text-cream text-xs font-semibold inline-flex items-center gap-1 cursor-pointer border border-cream/10"
                    >
                      <Pencil className="w-3.5 h-3.5 text-gold" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedOrder(order)}
                      className="h-8 px-3 rounded-lg bg-charcoal-lighter hover:bg-cream/15 text-cream text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer border border-cream/10"
                    >
                      <Eye className="w-3.5 h-3.5 text-gold" />
                      Details
                    </button>
                  </div>
                </div>

                {/* Reopen Order Action */}
                <button
                  type="button"
                  onClick={() => setReopenTarget(order)}
                  className="w-full h-8 rounded-lg bg-charcoal hover:bg-amber-500/10 text-cream-muted hover:text-amber-300 border border-cream/10 hover:border-amber-500/30 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reopen Order
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center py-20 text-center rounded-2xl bg-charcoal-light/40 border border-cream/5">
          <CheckCircle2 className="w-10 h-10 text-cream-muted mb-3" />
          <h3 className="text-base font-semibold text-cream">
            No completed orders match your filters
          </h3>
          <p className="text-xs text-cream-muted mt-1">
            Completed orders from Delivery, Dine In, and Take Away are preserved here permanently.
          </p>
        </div>
      )}

      {/* Complete Order Details Modal */}
      <Dialog open={!!selectedOrder} onOpenChange={(o) => !o && setSelectedOrder(null)}>
        <DialogContent className="bg-charcoal-light border-cream/15 text-cream max-w-lg max-h-[90vh] overflow-y-auto">
          {selectedOrder && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center justify-between gap-2 text-lg">
                  <span>
                    {selectedOrder.dailyOrderNumber.startsWith("QRT-")
                      ? selectedOrder.dailyOrderNumber
                      : `Order ${formatOrderNumberDisplay(selectedOrder)}`}{" "}
                    <span className="text-xs font-mono text-cream-muted ml-1">
                      ({selectedOrder.orderNumber})
                    </span>
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                    Completed
                  </span>
                </DialogTitle>
              </DialogHeader>

              <div className="space-y-4 text-sm mt-2">
                <div className="rounded-xl bg-charcoal p-3.5 border border-cream/10 space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-cream-muted">Order Type</span>
                    <span className="font-semibold capitalize">
                      {selectedOrder.orderType.replace("_", " ")}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-cream-muted">Customer</span>
                    <span className="font-semibold">{selectedOrder.customerName}</span>
                  </div>
                  {selectedOrder.phoneNumber && (
                    <div className="flex justify-between">
                      <span className="text-cream-muted">Phone</span>
                      <span className="font-mono">{selectedOrder.phoneNumber}</span>
                    </div>
                  )}
                  {selectedOrder.tableNumber && (
                    <div className="flex justify-between">
                      <span className="text-cream-muted">Table Number</span>
                      <span className="font-semibold text-gold">{selectedOrder.tableNumber}</span>
                    </div>
                  )}
                  {selectedOrder.deliveryAddress && (
                    <div className="flex justify-between gap-4">
                      <span className="text-cream-muted shrink-0">Delivery Address</span>
                      <span className="text-right">
                        {selectedOrder.deliveryAddress}
                        {selectedOrder.deliveryPincode ? ` (${selectedOrder.deliveryPincode})` : ""}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between gap-4">
                    <span className="text-cream-muted">Ordered At</span>
                    <span className="text-right">
                      {formatOrderTimestampIST({
                        iso: selectedOrder.createdAt,
                        date: selectedOrder.orderDate,
                        time: selectedOrder.orderTime,
                      })}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-cream-muted">Completed At</span>
                    <span className="text-emerald-400 text-right font-medium">
                      {formatOrderTimestampIST({
                        iso: selectedOrder.completedAt,
                        date: selectedOrder.completedDate,
                        time: selectedOrder.completedTime,
                      })}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-cream-muted">Google Sheets Sync</span>
                    <span>
                      {selectedOrder.sheetsSyncStatus} ({selectedOrder.sheetsTab})
                    </span>
                  </div>
                </div>

                {selectedOrder.specialInstructions && (
                  <div className="rounded-xl bg-chili/10 border border-chili/25 p-3 text-xs flex items-start gap-2">
                    <MessageSquare className="w-4 h-4 text-chili shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold text-chili block">Special Instructions</span>
                      <span>{selectedOrder.specialInstructions}</span>
                    </div>
                  </div>
                )}

                <div className="rounded-xl bg-charcoal p-3.5 border border-cream/10">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-cream-muted mb-2.5">
                    Ordered Items ({selectedOrder.totalItemCount})
                  </h4>
                  <ul className="space-y-2 text-xs">
                    {selectedOrder.items.map((item, idx) => (
                      <li key={item.id ?? idx} className="flex justify-between gap-2">
                        <span>
                          {item.quantity} &times; {item.name}{" "}
                          <span className="text-cream-muted">(@ ₹{item.price})</span>
                          {item.customizations && (
                            <span className="block text-[11px] text-cream-muted">
                              Add-ons / Notes: {item.customizations}
                            </span>
                          )}
                        </span>
                        <span className="font-mono font-semibold shrink-0">₹{item.subtotal}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="border-t border-cream/10 mt-3 pt-2.5 space-y-1 text-xs">
                    <div className="flex justify-between text-cream-muted">
                      <span>Subtotal</span>
                      <span>₹{selectedOrder.subtotal}</span>
                    </div>
                    {selectedOrder.tax > 0 && (
                      <div className="flex justify-between text-cream-muted">
                        <span>Tax</span>
                        <span>₹{selectedOrder.tax}</span>
                      </div>
                    )}
                    {selectedOrder.deliveryCharges > 0 && (
                      <div className="flex justify-between text-cream-muted">
                        <span>Delivery Charges</span>
                        <span>₹{selectedOrder.deliveryCharges}</span>
                      </div>
                    )}
                    {selectedOrder.discount > 0 && (
                      <div className="flex justify-between text-emerald-400">
                        <span>Discount</span>
                        <span>-₹{selectedOrder.discount}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-sm font-extrabold text-gold pt-1">
                      <span>Grand Total ({selectedOrder.paymentMethod} · {selectedOrder.paymentStatus})</span>
                      <span>₹{selectedOrder.totalAmount}</span>
                    </div>
                  </div>
                </div>

                {/* Completion & Edit History */}
                {(selectedOrder.firstCompletedAt ||
                  (selectedOrder.completionHistory && selectedOrder.completionHistory.length > 0)) && (
                  <div className="rounded-xl bg-charcoal p-3.5 border border-cream/10 space-y-2 text-xs">
                    <h4 className="font-bold uppercase tracking-wider text-cream-muted flex items-center gap-1.5">
                      <History className="w-3.5 h-3.5 text-gold" />
                      Completion &amp; Edit History
                    </h4>
                    {selectedOrder.firstCompletedAt && (
                      <div className="flex justify-between text-[11px]">
                        <span className="text-cream-muted">Original Completion</span>
                        <span className="font-mono text-cream/90">
                          {formatOrderTimestampIST({ iso: selectedOrder.firstCompletedAt })}
                        </span>
                      </div>
                    )}
                    {selectedOrder.completionHistory && selectedOrder.completionHistory.length > 0 && (
                      <ul className="space-y-1.5 pt-1 border-t border-cream/5">
                        {selectedOrder.completionHistory.map((h) => (
                          <li key={h.id} className="flex items-start justify-between gap-2 text-[11px]">
                            <span className="text-cream/85">
                              <span className="capitalize font-semibold text-gold">{h.eventType}</span>
                              {h.notes ? ` — ${h.notes}` : ""}
                            </span>
                            <span className="text-cream-muted whitespace-nowrap">
                              {formatOrderTimestampIST({
                                iso: h.eventAt,
                                date: h.eventDate,
                                time: h.eventTime,
                              })}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      const target = selectedOrder;
                      setSelectedOrder(null);
                      setEditingOrder(target);
                    }}
                    className="h-9 px-3.5 rounded-lg bg-charcoal hover:bg-cream/10 border border-cream/15 text-xs font-semibold text-cream inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5 text-gold" />
                    Edit Order
                  </button>
                  <button
                    type="button"
                    onClick={() => setReopenTarget(selectedOrder)}
                    className="h-9 px-3.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-xs font-semibold text-amber-300 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reopen Order
                  </button>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Edit Order Modal */}
      <EditOrderModal
        order={editingOrder}
        open={!!editingOrder}
        onClose={() => setEditingOrder(null)}
        onSave={onEditOrder}
      />

      {/* Reopen Order Confirmation Dialog */}
      <AlertDialog
        open={!!reopenTarget}
        onOpenChange={(open) => !open && !reopening && setReopenTarget(null)}
      >
        <AlertDialogContent className="bg-charcoal-light border-cream/15 text-cream">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-cream">
              Reopen Order {reopenTarget ? formatOrderNumberDisplay(reopenTarget) : ""}?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-cream-muted text-xs leading-relaxed">
              Are you sure you want to reopen this completed order? It will move back to the{" "}
              <strong className="text-cream">
                {reopenTarget?.orderType === "dine_in"
                  ? "Dine In"
                  : reopenTarget?.orderType === "take_away"
                    ? "Take Away"
                    : "Delivery"}
              </strong>{" "}
              active module while preserving its original order number ({reopenTarget?.orderNumber}),
              creation timestamp, and completion history.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={reopening}
              className="bg-charcoal border-cream/15 text-cream hover:bg-cream/10 cursor-pointer"
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={reopening}
              onClick={(e) => {
                e.preventDefault();
                handleConfirmReopen();
              }}
              className="bg-amber-600 hover:bg-amber-500 text-white font-bold cursor-pointer"
            >
              {reopening ? "Reopening..." : "Reopen Order"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
