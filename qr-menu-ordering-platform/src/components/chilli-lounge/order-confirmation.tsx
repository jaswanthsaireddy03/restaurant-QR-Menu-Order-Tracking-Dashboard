"use client";

import { useEffect, useState } from "react";
import { formatPrefixedOrderNumber, useOrderStore } from "@/lib/store";
import { apiFetch } from "@/lib/api";
import { Flame, AlertCircle, RotateCcw, Clock } from "lucide-react";
import { motion } from "framer-motion";

const estimatedTimes: Record<string, string> = {
  dine_in: "20-30 minutes",
  delivery: "40-50 minutes",
  take_away: "15-25 minutes",
};

export function OrderConfirmation() {
  const orderId = useOrderStore((s) => s.orderId);
  const orderType = useOrderStore((s) => s.orderType);
  const confirmedOrder = useOrderStore((s) => s.confirmedOrder);
  const webhookError = useOrderStore((s) => s.webhookError);
  const resetOrder = useOrderStore((s) => s.resetOrder);
  const [liveStatus, setLiveStatus] = useState<string>(
    confirmedOrder?.orderStatus || "New"
  );
  const displayNumber = confirmedOrder
    ? confirmedOrder.displayOrderNumber ||
      formatPrefixedOrderNumber(
        confirmedOrder.dailyOrderNumber,
        confirmedOrder.orderType,
        confirmedOrder.orderNumber
      )
    : orderId || "";

  useEffect(() => {
    if (!orderId) return;
    const timer = setInterval(async () => {
      try {
        const res = await apiFetch(`/api/orders/${encodeURIComponent(orderId)}`);
        if (res.ok) {
          const data = await res.json();
          if (data.order_status) setLiveStatus(data.order_status);
        }
      } catch {
        // ignore polling error on confirmation screen
      }
    }, 8000);
    return () => clearInterval(timer);
  }, [orderId]);

  return (
    <div className="min-h-screen bg-[#1f1a17] flex flex-col items-center justify-center px-6">
      <motion.div
        initial={{ scale: 0.8, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", duration: 0.6, bounce: 0.3 }}
        className="flex flex-col items-center text-center max-w-sm w-full"
      >
        {/* ── Steam/Glow Icon ──────────────────────── */}
        <motion.div
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          transition={{ delay: 0.2, type: "spring", stiffness: 200, damping: 12 }}
          className="relative mb-6"
        >
          {/* Warm glow ring */}
          <div className="confirmation-glow absolute inset-[-16px] rounded-full bg-[#f4b41a]/10" />

          {/* Steam particles */}
          <div className="absolute -top-4 left-1/2 -translate-x-1/2 flex gap-3">
            <div className="steam-particle w-2 h-2 rounded-full bg-[#fbf3e7]/20" />
            <div className="steam-particle w-1.5 h-1.5 rounded-full bg-[#f4b41a]/25" />
            <div className="steam-particle w-2 h-2 rounded-full bg-[#fbf3e7]/15" />
          </div>

          {/* Icon circle */}
          <div className="relative w-24 h-24 rounded-full bg-gradient-to-br from-[#f4b41a]/20 to-[#e8402c]/10 border border-[#f4b41a]/30 flex items-center justify-center">
            <Flame className="w-12 h-12 text-[#f4b41a]" />
          </div>
        </motion.div>

        {/* Subtitle */}
        <motion.p
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.35 }}
          className="text-sm text-[#a89b8c] mb-1.5 font-semibold uppercase tracking-widest"
        >
          Order Placed Successfully
        </motion.p>

        {/* Order Number — warm reveal */}
        <motion.p
          initial={{ y: 20, opacity: 0, filter: "blur(8px)" }}
          animate={{ y: 0, opacity: 1, filter: "blur(0px)" }}
          transition={{ delay: 0.5, duration: 0.6, ease: "easeOut" }}
          className="text-[2.25rem] font-extrabold text-[#f4b41a] mb-1 tracking-tight tabular-nums"
          style={{ fontFamily: "var(--font-fraunces), serif" }}
        >
          {displayNumber.startsWith("QRT-")
            ? displayNumber
            : `Order #${displayNumber}`}
        </motion.p>
        <p className="text-xs font-mono text-[#a89b8c] mb-3">
          Order ID: {orderId}
        </p>

        {/* Live status + total summary */}
        <div className="flex items-center gap-2 mb-3">
          <span className="px-3 py-1 rounded-full bg-[#f4b41a]/15 border border-[#f4b41a]/30 text-[#f4b41a] text-xs font-bold">
            Status: {liveStatus}
          </span>
          {confirmedOrder && (
            <span className="px-3 py-1 rounded-full bg-[#2a2420] border border-[#3d3530] text-[#fbf3e7] text-xs font-semibold tabular-nums">
              ₹{confirmedOrder.grandTotal} &middot; {confirmedOrder.paymentMethod}
            </span>
          )}
        </div>

        {/* Estimated time */}
        {orderType && estimatedTimes[orderType] && (
          <motion.p
            initial={{ y: 10, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.6 }}
            className="flex items-center gap-1.5 text-[#a89b8c] text-sm mb-7"
          >
            <Clock className="w-3.5 h-3.5" />
            Estimated time: {estimatedTimes[orderType]}
          </motion.p>
        )}

        {/* Message Card */}
        <motion.div
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.65 }}
          className="bg-[#2a2420] rounded-2xl p-6 border border-[#3d3530] w-full mb-5"
        >
          {orderType === "dine_in" ? (
            <div className="flex flex-col gap-2">
              <p className="text-[#fbf3e7] text-sm leading-relaxed">
                Please wait at your table. We&apos;ll call your order number when
                it&apos;s ready.
              </p>
              <p className="text-[#a89b8c] text-xs leading-relaxed">
                Thank you for dining with us at Dine Devine!
              </p>
            </div>
          ) : orderType === "take_away" ? (
            <div className="flex flex-col gap-2">
              <p className="text-[#fbf3e7] text-sm leading-relaxed">
                Your order #{displayNumber} is being prepared — please collect it at the counter in your name.
              </p>
              <p className="text-[#a89b8c] text-xs leading-relaxed">
                Thank you for choosing Dine Devine!
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <p className="text-[#fbf3e7] text-sm leading-relaxed">
                Your order has been placed and will be delivered to the provided
                address.
              </p>
              <p className="text-[#a89b8c] text-xs leading-relaxed">
                Thank you for choosing Dine Devine!
              </p>
            </div>
          )}
        </motion.div>

        {/* Webhook Error Notice */}
        {webhookError && (
          <motion.div
            initial={{ y: 10, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.7 }}
            className="flex items-start gap-2.5 bg-[#f4b41a]/10 border border-[#f4b41a]/30 rounded-xl p-3.5 w-full mb-5"
          >
            <AlertCircle className="w-4 h-4 text-[#f4b41a] mt-0.5 flex-shrink-0" />
            <p className="text-xs text-[#f4b41a]/90 leading-relaxed text-left">
              Your order is safely saved in our kitchen system. Spreadsheet sync is queued and will retry automatically.
            </p>
          </motion.div>
        )}

        {/* New Order Button */}
        <motion.button
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.8 }}
          onClick={resetOrder}
          className="flex items-center gap-2.5 bg-[#e8402c] text-white rounded-2xl px-7 py-3.5 font-bold text-sm hover:bg-[#d63825] active:scale-[0.97] transition-all shadow-lg shadow-[#e8402c]/25"
        >
          <RotateCcw className="w-4 h-4" />
          Place New Order
        </motion.button>
      </motion.div>

      {/* Footer */}
      <p className="mt-auto pt-10 text-[0.7rem] text-[#a89b8c]/40 tracking-wide">
        Dine Devine &bull; Fine Dining
      </p>
    </div>
  );
}
