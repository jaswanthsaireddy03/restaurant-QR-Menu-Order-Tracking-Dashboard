"use client";

import { useState, useMemo, useCallback } from "react";
import {
  format,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  addDays,
  addMonths,
  subMonths,
  isSameMonth,
  isToday,
  parseISO,
  subDays,
} from "date-fns";
import {
  ChevronLeft,
  ChevronRight,
  Truck,
  UtensilsCrossed,
  IndianRupee,
  LayoutGrid,
  Package,
  CalendarDays,
  Clock,
  Flame,
} from "lucide-react";
import type { Order } from "@/types/order";

type TypeFilter = "all" | "delivery" | "dine_in" | "take_away";

interface DateSummaryEntry {
  total: number;
  delivery: number;
  dineIn: number;
  takeAway: number;
}

interface CalendarAnalyticsProps {
  orders: Order[];
}

type QuickRange = "today" | "week" | "7days" | "month";

export function CalendarAnalytics({ orders }: CalendarAnalyticsProps) {
  const today = new Date();
  const todayStr = format(today, "yyyy-MM-dd");

  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [viewMode, setViewMode] = useState<"today" | "day" | "range">("today");
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [rangeStart, setRangeStart] = useState<string | null>(null);
  const [rangeEnd, setRangeEnd] = useState<string | null>(null);
  const [isPickingRange, setIsPickingRange] = useState(false);

  const monthPrefix = format(currentMonth, "yyyy-MM");

  const dateSummary = useMemo(() => {
    const summary: Record<string, DateSummaryEntry> = {};
    for (const o of orders) {
      const date = o.orderDate;
      if (!summary[date]) {
        summary[date] = { total: 0, delivery: 0, dineIn: 0, takeAway: 0 };
      }
      summary[date].total++;
      if (o.orderType === "take_away") summary[date].takeAway++;
      else if (o.orderType === "delivery") summary[date].delivery++;
      else summary[date].dineIn++;
    }
    return summary;
  }, [orders]);

  const filteredSummary = useMemo(() => {
    if (typeFilter === "all") return dateSummary;
    const result: Record<string, DateSummaryEntry> = {};
    for (const [date, v] of Object.entries(dateSummary)) {
      if (typeFilter === "delivery" && v.delivery > 0) {
        result[date] = { total: v.delivery, delivery: v.delivery, dineIn: 0, takeAway: 0 };
      } else if (typeFilter === "dine_in" && v.dineIn > 0) {
        result[date] = { total: v.dineIn, delivery: 0, dineIn: v.dineIn, takeAway: 0 };
      } else if (typeFilter === "take_away" && v.takeAway > 0) {
        result[date] = { total: v.takeAway, delivery: 0, dineIn: 0, takeAway: v.takeAway };
      }
    }
    return result;
  }, [dateSummary, typeFilter]);

  const monthStart = startOfMonth(currentMonth);
  const monthEnd = endOfMonth(currentMonth);
  const calStart = startOfWeek(monthStart, { weekStartsOn: 1 });
  const calEnd = endOfWeek(monthEnd, { weekStartsOn: 1 });

  const days = useMemo(() => {
    const d: Date[] = [];
    let day = calStart;
    while (day <= calEnd) {
      d.push(day);
      day = addDays(day, 1);
    }
    return d;
  }, [calStart, calEnd]);

  const dayStr = (d: Date) => format(d, "yyyy-MM-dd");

  const { fromStr, toStr } = useMemo(() => {
    if (viewMode === "today") return { fromStr: todayStr, toStr: todayStr };
    if (viewMode === "day" && selectedDate) return { fromStr: selectedDate, toStr: selectedDate };
    if (viewMode === "range" && rangeStart && rangeEnd) {
      return {
        fromStr: rangeStart > rangeEnd ? rangeEnd : rangeStart,
        toStr: rangeEnd > rangeStart ? rangeEnd : rangeStart,
      };
    }
    return { fromStr: todayStr, toStr: todayStr };
  }, [viewMode, todayStr, selectedDate, rangeStart, rangeEnd]);

  const filteredRangeOrders = useMemo(() => {
    return orders.filter((o) => {
      if (o.orderDate < fromStr || o.orderDate > toStr) return false;
      if (typeFilter === "all") return true;
      return o.orderType === typeFilter;
    });
  }, [orders, fromStr, toStr, typeFilter]);

  const summary = useMemo(() => {
    let total = 0;
    let delivery = 0;
    let dineIn = 0;
    let takeAway = 0;
    let completed = 0;
    let cancelled = 0;
    let revenue = 0;
    let deliveryRevenue = 0;
    let dineInRevenue = 0;
    let takeAwayRevenue = 0;
    for (const o of filteredRangeOrders) {
      total++;
      if (o.orderStatus === "Completed") completed++;
      if (o.orderStatus === "Cancelled") cancelled++;
      const nonCancelled = o.orderStatus !== "Cancelled";
      if (nonCancelled) {
        revenue += o.totalAmount;
      }
      if (o.orderType === "take_away") {
        takeAway++;
        if (nonCancelled) takeAwayRevenue += o.totalAmount;
      } else if (o.orderType === "delivery") {
        delivery++;
        if (nonCancelled) deliveryRevenue += o.totalAmount;
      } else {
        dineIn++;
        if (nonCancelled) dineInRevenue += o.totalAmount;
      }
    }
    return {
      total,
      delivery,
      dineIn,
      takeAway,
      completed,
      cancelled,
      revenue,
      deliveryRevenue,
      dineInRevenue,
      takeAwayRevenue,
    };
  }, [filteredRangeOrders]);

  const peakHours = useMemo(() => {
    const hourCounts: Record<string, number> = {};
    for (const o of filteredRangeOrders) {
      const hr = o.orderTime.slice(0, 2);
      const label = `${hr}:00`;
      hourCounts[label] = (hourCounts[label] || 0) + 1;
    }
    return Object.entries(hourCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
  }, [filteredRangeOrders]);

  const topItems = useMemo(() => {
    const itemMap: Record<string, { name: string; qty: number; revenue: number }> = {};
    for (const o of filteredRangeOrders) {
      if (o.orderStatus === "Cancelled") continue;
      for (const item of o.items) {
        if (!itemMap[item.name]) {
          itemMap[item.name] = { name: item.name, qty: 0, revenue: 0 };
        }
        itemMap[item.name].qty += item.quantity;
        itemMap[item.name].revenue += item.subtotal;
      }
    }
    return Object.values(itemMap)
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 5);
  }, [filteredRangeOrders]);

  const handleDayClick = useCallback(
    (ds: string) => {
      if (isPickingRange) {
        if (!rangeStart || (rangeStart && rangeEnd)) {
          setRangeStart(ds);
          setRangeEnd(null);
        } else {
          const s = rangeStart > ds ? ds : rangeStart;
          const e = rangeStart > ds ? rangeStart : ds;
          setRangeStart(s);
          setRangeEnd(e);
          setIsPickingRange(false);
          setViewMode("range");
          setSelectedDate(null);
        }
      } else if (selectedDate === ds) {
        setSelectedDate(null);
        setViewMode("today");
      } else {
        setSelectedDate(ds);
        setViewMode("day");
      }
    },
    [isPickingRange, rangeStart, rangeEnd, selectedDate]
  );

  const applyQuickRange = useCallback(
    (preset: QuickRange) => {
      setIsPickingRange(false);
      if (preset === "today") {
        setViewMode("today");
        setSelectedDate(null);
        setRangeStart(null);
        setRangeEnd(null);
      } else if (preset === "week") {
        setRangeStart(format(startOfWeek(today, { weekStartsOn: 1 }), "yyyy-MM-dd"));
        setRangeEnd(format(endOfWeek(today, { weekStartsOn: 1 }), "yyyy-MM-dd"));
        setSelectedDate(null);
        setViewMode("range");
      } else if (preset === "7days") {
        setRangeStart(format(subDays(today, 6), "yyyy-MM-dd"));
        setRangeEnd(todayStr);
        setSelectedDate(null);
        setViewMode("range");
      } else if (preset === "month") {
        setRangeStart(format(startOfMonth(today), "yyyy-MM-dd"));
        setRangeEnd(format(endOfMonth(today), "yyyy-MM-dd"));
        setSelectedDate(null);
        setViewMode("range");
      }
    },
    [today, todayStr]
  );

  const rangeLabel = useMemo(() => {
    if (viewMode === "today") return "Today's Orders";
    if (viewMode === "day" && selectedDate) {
      return isToday(parseISO(selectedDate))
        ? "Today's Orders"
        : format(parseISO(selectedDate + "T00:00:00"), "EEEE, MMM d");
    }
    if (viewMode === "range" && rangeStart && rangeEnd) {
      const from = parseISO(rangeStart + "T00:00:00");
      const to = parseISO(rangeEnd + "T00:00:00");
      if (rangeStart === rangeEnd) {
        return isToday(from) ? "Today's Orders" : format(from, "EEEE, MMM d");
      }
      return `${format(from, "MMM d")} — ${format(to, "MMM d, yyyy")}`;
    }
    return "Today's Orders";
  }, [viewMode, selectedDate, rangeStart, rangeEnd]);

  const monthTotals = useMemo(() => {
    let total = 0;
    let delivery = 0;
    let dineIn = 0;
    let takeAway = 0;
    let revenue = 0;
    for (const o of orders) {
      if (!o.orderDate.startsWith(monthPrefix)) continue;
      if (typeFilter !== "all" && o.orderType !== typeFilter) continue;
      total++;
      if (o.orderStatus !== "Cancelled") revenue += o.totalAmount;
      if (o.orderType === "take_away") takeAway++;
      else if (o.orderType === "delivery") delivery++;
      else dineIn++;
    }
    return { total, delivery, dineIn, takeAway, revenue };
  }, [orders, monthPrefix, typeFilter]);

  const entryIcon = (order: Order) => {
    if (order.orderType === "take_away") return <Package className="w-4 h-4 text-takeaway shrink-0" />;
    if (order.orderType === "delivery") return <Truck className="w-4 h-4 text-chili shrink-0" />;
    return <UtensilsCrossed className="w-4 h-4 text-gold shrink-0" />;
  };

  const FILTER_OPTIONS: { key: TypeFilter; label: string; icon: typeof Truck; iconColor?: string }[] = [
    { key: "all", label: "All", icon: LayoutGrid },
    { key: "delivery", label: "Delivery", icon: Truck, iconColor: "text-chili" },
    { key: "dine_in", label: "Dine In", icon: UtensilsCrossed, iconColor: "text-gold" },
    { key: "take_away", label: "Take Away", icon: Package, iconColor: "text-takeaway" },
  ];

  const QUICK_RANGES: { key: QuickRange; label: string }[] = [
    { key: "today", label: "Today" },
    { key: "week", label: "This Week" },
    { key: "7days", label: "Last 7 Days" },
    { key: "month", label: "This Month" },
  ];

  const activeDate = viewMode === "day" ? selectedDate : viewMode === "today" ? todayStr : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {QUICK_RANGES.map((q) => (
            <button
              key={q.key}
              onClick={() => applyQuickRange(q.key)}
              className="px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer border bg-charcoal-light border-cream/10 text-cream-muted hover:text-cream hover:border-cream/20 shrink-0"
            >
              {q.label}
            </button>
          ))}
          <button
            onClick={() => {
              if (isPickingRange) {
                setIsPickingRange(false);
                setRangeStart(null);
                setRangeEnd(null);
              } else {
                setIsPickingRange(true);
                setRangeStart(null);
                setRangeEnd(null);
              }
            }}
            className={`px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer border shrink-0 ${
              isPickingRange || viewMode === "range"
                ? "bg-gold/15 border-gold/30 text-gold"
                : "bg-charcoal-light border-cream/10 text-cream-muted hover:text-cream"
            }`}
          >
            {isPickingRange ? "Cancel Range" : "Custom Range"}
          </button>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {FILTER_OPTIONS.map((f) => {
            const Icon = f.icon;
            return (
              <button
                key={f.key}
                onClick={() => setTypeFilter(f.key)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-all shrink-0 cursor-pointer border ${
                  typeFilter === f.key
                    ? "bg-cream/10 text-cream border-cream/15"
                    : "text-cream-muted hover:text-cream/80 border-transparent"
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${f.iconColor || ""}`} />
                <span>{f.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Summary Card */}
      <div className="rounded-xl bg-charcoal-light border border-cream/10 p-5 sm:p-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base sm:text-lg font-bold text-cream">{rangeLabel}</h3>
          <span className="text-xs font-medium text-cream-muted">
            {summary.total} total order{summary.total !== 1 ? "s" : ""}
          </span>
        </div>

        {/* Combined Order Counts Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 mb-5">
          <div className="rounded-lg bg-charcoal-lighter/50 border border-cream/10 p-3">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-cream-muted block">
              Total Orders
            </span>
            <span className="text-xl font-extrabold text-cream mt-0.5 block">
              {summary.total}
            </span>
          </div>
          <div className="rounded-lg bg-charcoal-lighter/50 border border-chili/20 p-3">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-chili block">
              Delivery Orders
            </span>
            <span className="text-xl font-extrabold text-chili mt-0.5 block">
              {summary.delivery}
            </span>
          </div>
          <div className="rounded-lg bg-charcoal-lighter/50 border border-gold/20 p-3">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-gold block">
              Dine In Orders
            </span>
            <span className="text-xl font-extrabold text-gold mt-0.5 block">
              {summary.dineIn}
            </span>
          </div>
          <div className="rounded-lg bg-charcoal-lighter/50 border border-takeaway/20 p-3">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-takeaway block">
              Take Away Orders
            </span>
            <span className="text-xl font-extrabold text-takeaway mt-0.5 block">
              {summary.takeAway}
            </span>
          </div>
          <div className="rounded-lg bg-charcoal-lighter/50 border border-emerald-500/20 p-3">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-400 block">
              Completed Orders
            </span>
            <span className="text-xl font-extrabold text-emerald-400 mt-0.5 block">
              {summary.completed}
            </span>
          </div>
          <div className="rounded-lg bg-charcoal-lighter/50 border border-red-500/20 p-3">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-red-400 block">
              Cancelled Orders
            </span>
            <span className="text-xl font-extrabold text-red-400 mt-0.5 block">
              {summary.cancelled}
            </span>
          </div>
        </div>

        {/* Total Revenue & Revenue by Order Type */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
          <div className="flex items-center gap-2 px-4 py-3 rounded-lg bg-charcoal-lighter/50 border border-gold/25">
            <IndianRupee className="w-5 h-5 text-gold shrink-0" />
            <div>
              <span className="text-xl font-extrabold text-gold block leading-tight">
                {summary.revenue.toLocaleString("en-IN")}
              </span>
              <span className="text-[10px] text-cream-muted uppercase tracking-wider">
                Total Revenue
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 px-4 py-3 rounded-lg bg-charcoal-lighter/50 border border-chili/20">
            <Truck className="w-4 h-4 text-chili shrink-0" />
            <div>
              <span className="text-lg font-extrabold text-cream block leading-tight">
                ₹{summary.deliveryRevenue.toLocaleString("en-IN")}
              </span>
              <span className="text-[10px] text-chili uppercase tracking-wider">
                Delivery Revenue
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 px-4 py-3 rounded-lg bg-charcoal-lighter/50 border border-gold/20">
            <UtensilsCrossed className="w-4 h-4 text-gold shrink-0" />
            <div>
              <span className="text-lg font-extrabold text-cream block leading-tight">
                ₹{summary.dineInRevenue.toLocaleString("en-IN")}
              </span>
              <span className="text-[10px] text-gold uppercase tracking-wider">
                Dine In Revenue
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 px-4 py-3 rounded-lg bg-charcoal-lighter/50 border border-takeaway/20">
            <Package className="w-4 h-4 text-takeaway shrink-0" />
            <div>
              <span className="text-lg font-extrabold text-cream block leading-tight">
                ₹{summary.takeAwayRevenue.toLocaleString("en-IN")}
              </span>
              <span className="text-[10px] text-takeaway uppercase tracking-wider">
                Take Away Revenue
              </span>
            </div>
          </div>
        </div>

        {filteredRangeOrders.length > 0 ? (
          <div className="space-y-2 max-h-72 overflow-y-auto custom-scrollbar">
            {filteredRangeOrders.map((order) => (
              <div
                key={order.id}
                className="flex items-center justify-between gap-3 px-4 py-3 rounded-lg bg-charcoal-lighter/50 border border-cream/10"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {entryIcon(order)}
                  <div className="min-w-0">
                    <span className="text-sm font-semibold text-cream">
                      {order.dailyOrderNumber.startsWith("QRT-")
                        ? order.dailyOrderNumber
                        : `#${order.dailyOrderNumber}`}
                    </span>
                    <span className="text-[11px] font-mono text-cream-muted ml-1.5">
                      ({order.orderNumber})
                    </span>
                    <span className="text-xs text-cream-muted ml-2 truncate">
                      {order.customerName}
                      {order.tableNumber ? ` — Tbl ${order.tableNumber}` : ""}
                      {` · ${order.orderStatus}`}
                    </span>
                  </div>
                </div>
                <span className="text-sm font-bold text-gold shrink-0 flex items-center">
                  <IndianRupee className="w-3 h-3 mr-0.5" />
                  {order.totalAmount.toLocaleString("en-IN")}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-10 text-center">
            <CalendarDays className="w-10 h-10 text-cream-muted mb-3" />
            <p className="text-sm text-cream-muted">No orders in this period.</p>
          </div>
        )}
      </div>

      {/* Peak Hours & Top Items */}
      {(peakHours.length > 0 || topItems.length > 0) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
          {peakHours.length > 0 && (
            <div className="rounded-xl bg-charcoal-light border border-cream/10 p-4 sm:p-5">
              <div className="flex items-center gap-2 mb-4">
                <Clock className="w-4 h-4 text-chili" />
                <h4 className="text-sm font-bold text-cream">Peak Hours</h4>
              </div>
              <div className="space-y-2">
                {peakHours.map(([hour, count], idx) => {
                  const widthPct = Math.max(8, (count / peakHours[0][1]) * 100);
                  return (
                    <div key={hour} className="flex items-center gap-3">
                      <span className="text-xs font-mono text-cream-muted w-12 shrink-0">{hour}</span>
                      <div className="flex-1 h-6 bg-charcoal-lighter rounded-md overflow-hidden">
                        <div
                          className="h-full rounded-md flex items-center px-2"
                          style={{
                            width: `${widthPct}%`,
                            backgroundColor: idx === 0 ? "#E53935" : idx === 1 ? "#F9A825" : "rgba(150,150,150,0.25)",
                          }}
                        >
                          <span className="text-[10px] font-bold text-white">{count}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {topItems.length > 0 && (
            <div className="rounded-xl bg-charcoal-light border border-cream/10 p-4 sm:p-5">
              <div className="flex items-center gap-2 mb-4">
                <Flame className="w-4 h-4 text-gold" />
                <h4 className="text-sm font-bold text-cream">Top Items</h4>
              </div>
              <div className="space-y-2.5">
                {topItems.map((item, idx) => {
                  const widthPct = Math.max(8, (item.qty / topItems[0].qty) * 100);
                  return (
                    <div key={item.name}>
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-xs font-semibold text-cream truncate">
                          {idx + 1}. {item.name}
                        </span>
                        <span className="text-xs text-cream-muted shrink-0 ml-2">
                          {item.qty}x — <span className="text-gold font-bold">₹{item.revenue.toLocaleString("en-IN")}</span>
                        </span>
                      </div>
                      <div className="h-1.5 bg-charcoal-lighter rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${widthPct}%`,
                            backgroundColor: idx === 0 ? "#E53935" : idx === 1 ? "#F9A825" : "rgba(150,150,150,0.3)",
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Calendar */}
      <div className="rounded-xl bg-charcoal-light border border-cream/10 p-4 sm:p-6">
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-1">
            <button
              onClick={() => setCurrentMonth(subMonths(currentMonth, 1))}
              className="p-2 rounded-lg hover:bg-charcoal-lighter text-cream-muted hover:text-cream cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <h4 className="text-sm font-bold text-cream min-w-[130px] text-center">
              {format(currentMonth, "MMMM yyyy")}
            </h4>
            <button
              onClick={() => setCurrentMonth(addMonths(currentMonth, 1))}
              className="p-2 rounded-lg hover:bg-charcoal-lighter text-cream-muted hover:text-cream cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>
          {isPickingRange && (
            <span className="text-xs text-gold">
              {rangeStart && !rangeEnd ? `From ${rangeStart} — click end date` : "Click start date"}
            </span>
          )}
        </div>

        <div className="grid grid-cols-7 gap-1 mb-2">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
            <div key={d} className="text-center text-xs font-semibold text-cream-muted py-1.5">
              {d}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1">
          {days.map((day) => {
            const ds = dayStr(day);
            const inMonth = isSameMonth(day, currentMonth);
            const todayCell = isToday(day);
            const isSelected = activeDate === ds && !isPickingRange;
            const sum = filteredSummary[ds];

            return (
              <button
                key={ds}
                onClick={() => handleDayClick(ds)}
                className={`relative flex flex-col items-center justify-center py-2 rounded-lg text-sm transition-all cursor-pointer ${
                  !inMonth ? "text-cream-muted/20 pointer-events-none" : "hover:bg-charcoal-lighter"
                } ${todayCell && inMonth && !isSelected ? "ring-1 ring-gold/50" : ""} ${
                  isSelected ? "bg-cream/10 ring-2 ring-gold text-cream" : ""
                }`}
              >
                <span className={`text-xs sm:text-sm font-medium ${todayCell ? "text-gold font-bold" : "text-cream/80"}`}>
                  {format(day, "d")}
                </span>
                {sum && sum.total > 0 && inMonth && (
                  <span className="text-[10px] font-bold text-gold mt-0.5">{sum.total}</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Monthly Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-xl bg-charcoal-light border border-cream/10 p-4">
          <span className="text-xs font-medium uppercase tracking-wider text-cream-muted">
            {format(currentMonth, "MMM")} Total
          </span>
          <div className="text-2xl font-extrabold text-cream mt-1">{monthTotals.total}</div>
          <div className="text-xs text-gold mt-1">₹{monthTotals.revenue.toLocaleString("en-IN")}</div>
        </div>
        <div className="rounded-xl bg-charcoal-light border border-chili/20 p-4">
          <span className="text-xs font-medium uppercase tracking-wider text-chili">Delivery</span>
          <div className="text-2xl font-extrabold text-chili mt-1">{monthTotals.delivery}</div>
        </div>
        <div className="rounded-xl bg-charcoal-light border border-gold/20 p-4">
          <span className="text-xs font-medium uppercase tracking-wider text-gold">Dine In</span>
          <div className="text-2xl font-extrabold text-gold mt-1">{monthTotals.dineIn}</div>
        </div>
        <div className="rounded-xl bg-charcoal-light border border-takeaway/20 p-4">
          <span className="text-xs font-medium uppercase tracking-wider text-takeaway">Take Away</span>
          <div className="text-2xl font-extrabold text-takeaway mt-1">{monthTotals.takeAway}</div>
        </div>
      </div>
    </div>
  );
}
