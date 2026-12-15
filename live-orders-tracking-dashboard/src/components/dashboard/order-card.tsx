"use client";

import { useState } from "react";
import {
  formatOrderNumberDisplay,
  ORDER_STATUS_FLOW,
  type Order,
  type OrderStatus,
  type PaymentStatus,
} from "@/types/order";
import { formatOrderTimestampIST } from "@/lib/date-utils";
import {
  UtensilsCrossed,
  Truck,
  Phone,
  User,
  IndianRupee,
  Flame,
  Armchair,
  Clock,
  Package,
  MessageSquare,
  MapPin,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  CreditCard,
  Check,
} from "lucide-react";

interface OrderCardProps {
  order: Order;
  onStatusChange: (
    orderId: string,
    status: OrderStatus,
    paymentStatus?: PaymentStatus
  ) => Promise<void>;
  onResync: (orderId: string) => Promise<void>;
}

const STATUS_BADGE_STYLES: Record<OrderStatus, string> = {
  New: "bg-chili/20 text-chili border-chili/40",
  Accepted: "bg-blue-500/15 text-blue-400 border-blue-500/30",
  Preparing: "bg-gold/20 text-gold border-gold/40",
  Ready: "bg-emerald-500/20 text-emerald-400 border-emerald-500/40",
  "Out for Delivery": "bg-orange-500/20 text-orange-400 border-orange-500/40",
  Completed: "bg-emerald-600/20 text-emerald-400 border-emerald-500/30",
  Cancelled: "bg-red-500/15 text-red-400 border-red-500/30",
};

export function OrderCard({
  order,
  onStatusChange,
  onResync,
}: OrderCardProps) {
  const [updating, setUpdating] = useState(false);
  const [resyncing, setResyncing] = useState(false);

  const isDineIn = order.orderType === "dine_in";
  const isTakeAway = order.orderType === "take_away";
  const isCompleted = order.orderStatus === "Completed";
  const isCancelled = order.orderStatus === "Cancelled";
  const isActive = !isCompleted && !isCancelled;
  const allowedStatuses = ORDER_STATUS_FLOW[order.orderType];

  const borderClass = isCompleted
    ? "border-l-4 border-l-emerald-500/70 bg-charcoal-light/70"
    : isCancelled
      ? "border-l-4 border-l-red-500/50 bg-charcoal-light/60 opacity-75"
      : isTakeAway
        ? "border-l-4 border-l-takeaway bg-charcoal-light"
        : isDineIn
          ? "border-l-4 border-l-gold bg-charcoal-light"
          : "border-l-4 border-l-chili bg-charcoal-light";

  const typeBadgeClass = isTakeAway
    ? "bg-takeaway/15 text-takeaway border border-takeaway/30"
    : isDineIn
      ? "bg-gold/15 text-gold border border-gold/30"
      : "bg-chili/15 text-chili border border-chili/30";

  const handleStatusSelect = async (nextStatus: OrderStatus) => {
    if (nextStatus === order.orderStatus || updating) return;
    setUpdating(true);
    try {
      await onStatusChange(order.id, nextStatus);
    } finally {
      setUpdating(false);
    }
  };

  const handleMarkCompleted = async () => {
    if (!isActive || updating) return;
    setUpdating(true);
    try {
      await onStatusChange(order.id, "Completed");
    } finally {
      setUpdating(false);
    }
  };

  const handleTogglePayment = async () => {
    if (updating) return;
    setUpdating(true);
    try {
      const nextPayment: PaymentStatus =
        order.paymentStatus === "Paid" ? "Pending" : "Paid";
      await onStatusChange(order.id, order.orderStatus, nextPayment);
    } finally {
      setUpdating(false);
    }
  };

  const handleResyncClick = async () => {
    if (resyncing) return;
    setResyncing(true);
    try {
      await onResync(order.id);
    } finally {
      setResyncing(false);
    }
  };

  return (
    <div
      className={`
        relative rounded-xl border border-cream/10 overflow-hidden transition-all duration-300 flex flex-col
        ${order.isNew && !isCompleted ? "animate-order-glow animate-fade-in-up ring-1 ring-chili/50" : ""}
        ${borderClass}
      `}
    >
      {/* New badge */}
      {order.isNew && !isCompleted && (
        <div className="absolute top-3 right-3 z-10">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-chili text-chili-foreground animate-badge-pulse shadow-lg shadow-chili/30">
            <Flame className="w-3 h-3" />
            NEW
          </span>
        </div>
      )}

      <div className="p-5 flex-1 flex flex-col">
        {/* Daily Order Number + Unique Order ID + Status */}
        <div className="flex items-start justify-between gap-2 mb-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={`text-2xl font-extrabold tracking-tight leading-none whitespace-nowrap ${
                  isCompleted ? "text-cream-muted" : "text-cream"
                }`}
              >
                {formatOrderNumberDisplay(order)}
              </span>
              <span
                className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${STATUS_BADGE_STYLES[order.orderStatus]}`}
              >
                {order.orderStatus}
              </span>
            </div>
            <div className="flex items-center gap-2 text-xs text-cream-muted mt-1.5">
              <span className="font-mono text-[11px] text-cream/70">
                ID: {order.orderNumber}
              </span>
              <span>&middot;</span>
              <Clock className="w-3 h-3 shrink-0" />
              <span>
                {formatOrderTimestampIST({
                  iso: order.createdAt,
                  date: order.orderDate,
                  time: order.orderTime,
                })}
              </span>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider shrink-0 ${typeBadgeClass}`}
          >
            {isTakeAway ? (
              <>
                <Package className="w-3.5 h-3.5" />
                Take Away
              </>
            ) : isDineIn ? (
              <>
                <UtensilsCrossed className="w-3.5 h-3.5" />
                Dine In
              </>
            ) : (
              <>
                <Truck className="w-3.5 h-3.5" />
                Delivery
              </>
            )}
          </span>
        </div>

        {/* Order-type specific customer details */}
        <div className="flex flex-col gap-1.5 mb-3.5 text-sm">
          {isDineIn && order.tableNumber && (
            <div className="flex items-center gap-2 text-gold font-bold">
              <Armchair className="w-4 h-4 shrink-0" />
              <span>Table {order.tableNumber}</span>
            </div>
          )}

          <div className="flex items-center gap-2 text-cream/90">
            <User className="w-3.5 h-3.5 text-cream-muted shrink-0" />
            <span className="font-medium truncate">{order.customerName}</span>
          </div>

          {order.phoneNumber && (
            <div className="flex items-center gap-2 text-cream-muted">
              <Phone className="w-3.5 h-3.5 shrink-0" />
              <span className="font-mono text-xs">{order.phoneNumber}</span>
            </div>
          )}

          {order.orderType === "delivery" && order.deliveryAddress && (
            <div className="flex items-start gap-2 text-cream/80 text-xs leading-relaxed">
              <MapPin className="w-3.5 h-3.5 text-chili shrink-0 mt-0.5" />
              <span>
                {order.deliveryAddress}
                {order.deliveryPincode ? ` (${order.deliveryPincode})` : ""}
              </span>
            </div>
          )}
        </div>

        {/* Special Instructions */}
        {order.specialInstructions && (
          <div className="mb-3.5">
            <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-chili/10 border border-chili/20">
              <MessageSquare className="w-3.5 h-3.5 text-chili shrink-0 mt-0.5" />
              <div className="min-w-0">
                <span className="text-[10px] font-bold uppercase tracking-wider text-chili block mb-0.5">
                  Special Instructions
                </span>
                <p className="text-xs text-cream/90 leading-relaxed break-words">
                  {order.specialInstructions}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Ordered Items */}
        <div className="mb-4 border-t border-cream/10 pt-3 flex-1">
          <ul className="space-y-1.5">
            {order.items.map((item, idx) => (
              <li
                key={item.id ?? idx}
                className="flex items-start justify-between text-sm gap-2"
              >
                <span className="flex items-start gap-2 text-cream/90 min-w-0">
                  <span className="inline-flex items-center justify-center min-w-[22px] h-5 px-1 rounded bg-charcoal-lighter text-xs font-bold text-gold shrink-0">
                    {item.quantity}x
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate">{item.name}</span>
                    {item.customizations && (
                      <span className="block text-[11px] text-cream-muted">
                        {item.customizations}
                      </span>
                    )}
                  </span>
                </span>
                <span className="text-cream-muted whitespace-nowrap ml-3 text-xs font-mono shrink-0">
                  ₹{item.subtotal}
                </span>
              </li>
            ))}
          </ul>
        </div>

        {/* Payment + Total */}
        <div className="flex items-center justify-between border-t border-cream/10 pt-3 mb-3">
          <button
            type="button"
            onClick={handleTogglePayment}
            disabled={updating}
            title="Click to toggle payment status"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
              order.paymentStatus === "Paid"
                ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                : "bg-gold/10 text-gold border-gold/25 hover:bg-gold/20"
            }`}
          >
            <CreditCard className="w-3 h-3" />
            <span>
              {order.paymentMethod} &middot; {order.paymentStatus}
            </span>
          </button>

          <span className="text-xl font-extrabold text-gold flex items-center tabular-nums">
            <IndianRupee className="w-4 h-4 mr-0.5" />
            {order.totalAmount.toLocaleString("en-IN")}
          </span>
        </div>

        {/* Status Transition Control + Completed Button + Sheets Sync Indicator */}
        <div className="flex flex-col gap-2 pt-2 border-t border-cream/5">
          <div className="flex items-center justify-between gap-2">
            <select
              aria-label={`Change status for order ${order.displayOrderNumber} (${order.orderNumber})`}
              value={order.orderStatus}
              disabled={updating}
              onChange={(e) => handleStatusSelect(e.target.value as OrderStatus)}
              className="flex-1 h-9 rounded-lg bg-charcoal-lighter border border-cream/15 px-2.5 text-xs font-semibold text-cream focus:outline-none focus:border-gold cursor-pointer"
            >
              {allowedStatuses.map((s) => (
                <option key={s} value={s} className="bg-charcoal text-cream">
                  Status: {s}
                </option>
              ))}
            </select>

            {order.sheetsSyncStatus === "synced" ? (
              <span
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-emerald-500/10 text-emerald-400 text-[11px] font-medium shrink-0"
                title={`Synced to ${order.sheetsTab}`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Sheet
              </span>
            ) : (
              <button
                type="button"
                onClick={handleResyncClick}
                disabled={resyncing}
                title={order.sheetsLastError || "Retry Google Sheets sync"}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 text-[11px] font-semibold shrink-0 cursor-pointer"
              >
                {order.sheetsSyncStatus === "failed" ? (
                  <AlertTriangle className="w-3 h-3" />
                ) : (
                  <RefreshCw className={`w-3 h-3 ${resyncing ? "animate-spin" : ""}`} />
                )}
                {resyncing ? "Syncing" : "Retry Sync"}
              </button>
            )}
          </div>

          {isActive && (
            <button
              type="button"
              onClick={handleMarkCompleted}
              disabled={updating}
              className="w-full h-9 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Check className="w-4 h-4" strokeWidth={2.5} />
              {updating ? "Updating..." : "Completed"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
