"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { toast } from "sonner";
import { dashboardFetch } from "@/lib/api";
import type { OrderReportResponse, ReportMode } from "@/lib/report-types";
import { exportReportToExcel } from "@/lib/export-excel";
import { exportReportToPdf } from "@/lib/export-pdf";
import {
  formatISTDateShort,
  formatOrderTimestampIST,
  getCurrentMonthIST,
  getTodayIST,
  getYesterdayIST,
} from "@/lib/date-utils";
import { formatPrefixedOrderNumber, type Order } from "@/types/order";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  AreaChart,
  Area,
  Legend,
} from "recharts";
import {
  CalendarDays,
  CalendarRange,
  SlidersHorizontal,
  FileSpreadsheet,
  FileText,
  IndianRupee,
  RefreshCw,
  RotateCcw,
  TrendingUp,
  Award,
  Search,
  ChevronLeft,
  ChevronRight,
  UtensilsCrossed,
  Package,
  Truck,
} from "lucide-react";

interface CalendarAnalyticsProps {
  orders: Order[];
}

const MONTH_OPTIONS = [
  { value: "01", label: "January" },
  { value: "02", label: "February" },
  { value: "03", label: "March" },
  { value: "04", label: "April" },
  { value: "05", label: "May" },
  { value: "06", label: "June" },
  { value: "07", label: "July" },
  { value: "08", label: "August" },
  { value: "09", label: "September" },
  { value: "10", label: "October" },
  { value: "11", label: "November" },
  { value: "12", label: "December" },
];

const ORDERS_PER_PAGE = 25;

export function CalendarAnalytics({ orders }: CalendarAnalyticsProps) {
  const todayIST = getTodayIST();
  const currentMonthIST = getCurrentMonthIST();
  const currentYear = Number(currentMonthIST.slice(0, 4));
  const currentMonthNum = currentMonthIST.slice(5, 7);

  const [mode, setMode] = useState<ReportMode>("daily");

  // Daily controls
  const [dailyDate, setDailyDate] = useState<string>(todayIST);

  // Monthly controls
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonthNum);

  // Custom controls
  const [customStartDate, setCustomStartDate] = useState<string>(todayIST);
  const [customEndDate, setCustomEndDate] = useState<string>(todayIST);
  const [orderTypeFilter, setOrderTypeFilter] = useState<string>("all");
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>("all");
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<string>("all");
  const [paymentMethodFilter, setPaymentMethodFilter] = useState<string>("all");
  const [customSearch, setCustomSearch] = useState<string>("");

  // Data state
  const [report, setReport] = useState<OrderReportResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [exportingExcel, setExportingExcel] = useState<boolean>(false);
  const [exportingPdf, setExportingPdf] = useState<boolean>(false);
  const [ordersPage, setOrdersPage] = useState<number>(1);

  const yearOptions = useMemo(() => {
    const years: number[] = [];
    for (let y = currentYear - 3; y <= currentYear + 1; y++) {
      years.push(y);
    }
    return years;
  }, [currentYear]);

  const buildQueryString = useCallback(() => {
    const sp = new URLSearchParams();
    sp.set("mode", mode);
    if (mode === "daily") {
      sp.set("date", dailyDate || todayIST);
    } else if (mode === "monthly") {
      sp.set("month", `${selectedYear}-${selectedMonth}`);
    } else {
      sp.set("startDate", customStartDate || todayIST);
      sp.set("endDate", customEndDate || customStartDate || todayIST);
    }
    if (orderTypeFilter !== "all") sp.set("orderType", orderTypeFilter);
    if (orderStatusFilter !== "all") sp.set("orderStatus", orderStatusFilter);
    if (paymentStatusFilter !== "all") sp.set("paymentStatus", paymentStatusFilter);
    if (paymentMethodFilter !== "all") sp.set("paymentMethod", paymentMethodFilter);
    if (customSearch.trim()) sp.set("search", customSearch.trim());
    return sp.toString();
  }, [
    mode,
    dailyDate,
    todayIST,
    selectedYear,
    selectedMonth,
    customStartDate,
    customEndDate,
    orderTypeFilter,
    orderStatusFilter,
    paymentStatusFilter,
    paymentMethodFilter,
    customSearch,
  ]);

  const loadReport = useCallback(async (qs: string) => {
    const res = await dashboardFetch(`/api/admin/reports?${qs}`);
    if (!res.ok) {
      throw new Error(`Report API error (${res.status})`);
    }
    return (await res.json()) as OrderReportResponse;
  }, []);

  const fetchReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await loadReport(buildQueryString());
      setReport(data);
      setOrdersPage(1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load report");
    } finally {
      setLoading(false);
    }
  }, [buildQueryString, loadReport]);

  // Refetch when controls change OR when live orders array updates
  useEffect(() => {
    let cancelled = false;
    const qs = buildQueryString();
    loadReport(qs)
      .then((data) => {
        if (cancelled) return;
        setReport(data);
        setError(null);
        setOrdersPage(1);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to load report");
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [buildQueryString, loadReport, orders.length]);

  const handleResetFilters = () => {
    if (mode === "daily") {
      setDailyDate(todayIST);
    } else if (mode === "monthly") {
      setSelectedYear(currentYear);
      setSelectedMonth(currentMonthNum);
    } else {
      setCustomStartDate(todayIST);
      setCustomEndDate(todayIST);
    }
    setOrderTypeFilter("all");
    setOrderStatusFilter("all");
    setPaymentStatusFilter("all");
    setPaymentMethodFilter("all");
    setCustomSearch("");
  };

  const handleExportExcel = async () => {
    if (!report || exportingExcel) return;
    setExportingExcel(true);
    try {
      await exportReportToExcel(report);
      toast.success("Excel report downloaded");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Excel export failed");
    } finally {
      setExportingExcel(false);
    }
  };

  const handleExportPdf = () => {
    if (!report || exportingPdf) return;
    setExportingPdf(true);
    try {
      exportReportToPdf(report);
      toast.success("PDF report downloaded");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "PDF export failed");
    } finally {
      setExportingPdf(false);
    }
  };

  const summary = report?.summary;
  const reportOrders = report?.orders ?? [];
  const totalPages = Math.max(1, Math.ceil(reportOrders.length / ORDERS_PER_PAGE));
  const pagedOrders = useMemo(() => {
    const start = (ordersPage - 1) * ORDERS_PER_PAGE;
    return reportOrders.slice(start, start + ORDERS_PER_PAGE);
  }, [reportOrders, ordersPage]);

  const orderTypeChartData = useMemo(() => {
    if (!summary) return [];
    return [
      { name: "Dine In", orders: summary.dineInOrders, revenue: summary.dineInRevenue },
      { name: "Take Away", orders: summary.takeAwayOrders, revenue: summary.takeAwayRevenue },
      { name: "Delivery", orders: summary.deliveryOrders, revenue: summary.deliveryRevenue },
    ];
  }, [summary]);

  const paymentChartData = useMemo(() => {
    return (report?.paymentBreakdown ?? []).map((p) => ({
      method: p.method,
      paid: p.paidAmount,
      unpaid: p.unpaidAmount,
    }));
  }, [report?.paymentBreakdown]);

  const trendChartData = useMemo(() => {
    return (report?.dailyBreakdown ?? []).map((d) => ({
      dateLabel: d.date.slice(5),
      revenue: d.revenue,
      orders: d.totalOrders,
    }));
  }, [report?.dailyBreakdown]);

  return (
    <div className="space-y-6">
      {/* Top Bar: Report Mode Tabs + Export Buttons */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="inline-flex items-center bg-charcoal-light rounded-xl p-1 border border-cream/10 overflow-x-auto">
          {(
            [
              { key: "daily", label: "Daily Report", icon: CalendarDays },
              { key: "monthly", label: "Monthly Report", icon: CalendarRange },
              { key: "custom", label: "Custom Report", icon: SlidersHorizontal },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = mode === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setMode(t.key)}
                className={`inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer shrink-0 ${
                  active
                    ? "bg-charcoal-lighter text-gold border border-gold/30 shadow"
                    : "text-cream-muted hover:text-cream"
                }`}
              >
                <Icon className="w-4 h-4" />
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={fetchReport}
            disabled={loading}
            className="h-10 px-3 rounded-xl bg-charcoal-light border border-cream/10 text-xs font-semibold text-cream-muted hover:text-cream inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            disabled={!report || loading || exportingExcel}
            className="h-10 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
          >
            <FileSpreadsheet className="w-4 h-4" />
            {exportingExcel ? "Exporting..." : "Export Excel"}
          </button>

          <button
            type="button"
            onClick={handleExportPdf}
            disabled={!report || loading || exportingPdf}
            className="h-10 px-3.5 rounded-xl bg-chili hover:bg-chili/90 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
          >
            <FileText className="w-4 h-4" />
            {exportingPdf ? "Generating..." : "Export PDF"}
          </button>
        </div>
      </div>

      {/* Filter Controls Card */}
      <div className="rounded-xl bg-charcoal-light border border-cream/10 p-4 space-y-3">
        {mode === "daily" && (
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label
                htmlFor="daily-report-date"
                className="text-xs font-semibold uppercase tracking-wider text-cream-muted"
              >
                Select Date (IST)
              </label>
              <input
                id="daily-report-date"
                type="date"
                value={dailyDate}
                onChange={(e) => setDailyDate(e.target.value)}
                className="h-9 rounded-lg bg-charcoal border border-cream/15 px-3 text-xs font-semibold text-cream focus:outline-none focus:border-gold"
              />
            </div>

            <button
              type="button"
              onClick={() => setDailyDate(todayIST)}
              className={`h-9 px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                dailyDate === todayIST
                  ? "bg-gold/15 border-gold/40 text-gold"
                  : "bg-charcoal border-cream/10 text-cream-muted hover:text-cream"
              }`}
            >
              Today ({formatISTDateShort(todayIST)})
            </button>

            <button
              type="button"
              onClick={() => setDailyDate(getYesterdayIST())}
              className={`h-9 px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                dailyDate === getYesterdayIST()
                  ? "bg-gold/15 border-gold/40 text-gold"
                  : "bg-charcoal border-cream/10 text-cream-muted hover:text-cream"
              }`}
            >
              Yesterday
            </button>
          </div>
        )}

        {mode === "monthly" && (
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label
                htmlFor="monthly-report-month"
                className="text-xs font-semibold uppercase tracking-wider text-cream-muted"
              >
                Month
              </label>
              <select
                id="monthly-report-month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="h-9 rounded-lg bg-charcoal border border-cream/15 px-3 text-xs font-semibold text-cream focus:outline-none focus:border-gold"
              >
                {MONTH_OPTIONS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <label
                htmlFor="monthly-report-year"
                className="text-xs font-semibold uppercase tracking-wider text-cream-muted"
              >
                Year
              </label>
              <select
                id="monthly-report-year"
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                className="h-9 rounded-lg bg-charcoal border border-cream/15 px-3 text-xs font-semibold text-cream focus:outline-none focus:border-gold"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => {
                setSelectedYear(currentYear);
                setSelectedMonth(currentMonthNum);
              }}
              className="h-9 px-3 rounded-lg bg-charcoal border border-cream/10 text-xs font-semibold text-cream-muted hover:text-cream cursor-pointer"
            >
              Current Month
            </button>
          </div>
        )}

        {mode === "custom" && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-cream-muted block mb-1">
                Start Date
              </label>
              <input
                type="date"
                aria-label="Custom report start date"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
                className="w-full h-9 rounded-lg bg-charcoal border border-cream/15 px-2.5 text-xs font-semibold text-cream focus:outline-none focus:border-gold"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-cream-muted block mb-1">
                End Date
              </label>
              <input
                type="date"
                aria-label="Custom report end date"
                value={customEndDate}
                onChange={(e) => setCustomEndDate(e.target.value)}
                className="w-full h-9 rounded-lg bg-charcoal border border-cream/15 px-2.5 text-xs font-semibold text-cream focus:outline-none focus:border-gold"
              />
            </div>
          </div>
        )}

        {/* Shared Filters across Daily, Monthly, and Custom Reports */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2 border-t border-cream/10">
          <div>
            <label className="text-[11px] font-semibold uppercase tracking-wider text-cream-muted block mb-1">
              Order Type
            </label>
            <select
              aria-label="Filter report by order type"
              value={orderTypeFilter}
              onChange={(e) => setOrderTypeFilter(e.target.value)}
              className="w-full h-9 rounded-lg bg-charcoal border border-cream/15 px-2.5 text-xs font-semibold text-cream focus:outline-none focus:border-gold"
            >
              <option value="all">All Types</option>
              <option value="dine_in">Dine In</option>
              <option value="take_away">Take Away</option>
              <option value="delivery">Delivery</option>
            </select>
          </div>

          <div>
            <label className="text-[11px] font-semibold uppercase tracking-wider text-cream-muted block mb-1">
              Order Status
            </label>
            <select
              aria-label="Filter report by order status"
              value={orderStatusFilter}
              onChange={(e) => setOrderStatusFilter(e.target.value)}
              className="w-full h-9 rounded-lg bg-charcoal border border-cream/15 px-2.5 text-xs font-semibold text-cream focus:outline-none focus:border-gold"
            >
              <option value="all">All Statuses</option>
              <option value="Completed">Completed</option>
              <option value="Pending">Pending / Active</option>
              <option value="Cancelled">Cancelled</option>
            </select>
          </div>

          <div>
            <label className="text-[11px] font-semibold uppercase tracking-wider text-cream-muted block mb-1">
              Payment Status
            </label>
            <select
              aria-label="Filter report by payment status"
              value={paymentStatusFilter}
              onChange={(e) => setPaymentStatusFilter(e.target.value)}
              className="w-full h-9 rounded-lg bg-charcoal border border-cream/15 px-2.5 text-xs font-semibold text-cream focus:outline-none focus:border-gold"
            >
              <option value="all">All Payments</option>
              <option value="Paid">Paid</option>
              <option value="Unpaid">Unpaid</option>
            </select>
          </div>

          <div>
            <label className="text-[11px] font-semibold uppercase tracking-wider text-cream-muted block mb-1">
              Payment Method
            </label>
            <select
              aria-label="Filter report by payment method"
              value={paymentMethodFilter}
              onChange={(e) => setPaymentMethodFilter(e.target.value)}
              className="w-full h-9 rounded-lg bg-charcoal border border-cream/15 px-2.5 text-xs font-semibold text-cream focus:outline-none focus:border-gold"
            >
              <option value="all">All Methods</option>
              <option value="Cash">Cash</option>
              <option value="UPI">UPI</option>
              <option value="Card">Card</option>
              <option value="Online">Online</option>
            </select>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-cream-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={customSearch}
              onChange={(e) => setCustomSearch(e.target.value)}
              placeholder="Optional customer name, phone, table, or order # (DI-001, TA-002, DL-001)..."
              className="w-full h-9 pl-8 pr-3 rounded-lg bg-charcoal border border-cream/15 text-xs text-cream placeholder:text-cream-muted/60 focus:outline-none focus:border-gold"
            />
          </div>

          <button
            type="button"
            onClick={handleResetFilters}
            className="h-9 px-3 rounded-lg bg-charcoal border border-cream/15 text-xs font-semibold text-cream-muted hover:text-cream inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Filters
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-chili/15 border border-chili/30 p-4 text-xs text-cream">
          {error}
        </div>
      )}

      {loading && !report ? (
        <div className="flex items-center justify-center py-20 text-cream-muted text-sm gap-2">
          <RefreshCw className="w-4 h-4 animate-spin text-gold" />
          Loading report data...
        </div>
      ) : report && summary ? (
        <>
          {/* Reporting Period Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-cream-muted px-1">
            <span>
              Reporting Period:{" "}
              <strong className="text-cream">
                {report.period.startDate === report.period.endDate
                  ? formatISTDateShort(report.period.startDate)
                  : `${formatISTDateShort(report.period.startDate)} – ${formatISTDateShort(report.period.endDate)}`}
              </strong>
            </span>
            <span>Generated (IST): {report.period.generatedAtIST}</span>
          </div>

          {/* Primary KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="rounded-xl bg-charcoal-light border border-cream/10 p-4">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-cream-muted block">
                Total Orders
              </span>
              <span className="text-2xl font-extrabold text-cream mt-1 block tabular-nums">
                {summary.totalOrders}
              </span>
              <div className="flex flex-wrap gap-2 mt-2 text-[11px]">
                <span className="text-emerald-400">Completed: {summary.completedOrders}</span>
                <span className="text-gold">Pending: {summary.pendingOrders}</span>
                <span className="text-red-400">Cancelled: {summary.cancelledOrders}</span>
              </div>
            </div>

            <div className="rounded-xl bg-charcoal-light border border-gold/25 p-4">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-cream-muted block">
                Total Sales Revenue
              </span>
              <span className="text-2xl font-extrabold text-gold mt-1 flex items-center tabular-nums">
                <IndianRupee className="w-5 h-5 mr-0.5" />
                {summary.totalRevenue.toLocaleString("en-IN")}
              </span>
              <div className="flex flex-wrap gap-3 mt-2 text-[11px]">
                <span className="text-emerald-400">
                  Paid ({summary.paidOrders}): ₹{summary.paidRevenue.toLocaleString("en-IN")}
                </span>
                <span className="text-amber-300">
                  Unpaid ({summary.unpaidOrders}): ₹{summary.unpaidAmount.toLocaleString("en-IN")}
                </span>
              </div>
            </div>

            <div className="rounded-xl bg-charcoal-light border border-cream/10 p-4">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-cream-muted block">
                Order Type Mix
              </span>
              <div className="mt-2 space-y-1 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-gold inline-flex items-center gap-1.5">
                    <UtensilsCrossed className="w-3.5 h-3.5" /> Dine In ({summary.dineInOrders})
                  </span>
                  <span className="font-mono font-bold text-cream">
                    ₹{summary.dineInRevenue.toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-takeaway inline-flex items-center gap-1.5">
                    <Package className="w-3.5 h-3.5" /> Take Away ({summary.takeAwayOrders})
                  </span>
                  <span className="font-mono font-bold text-cream">
                    ₹{summary.takeAwayRevenue.toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-chili inline-flex items-center gap-1.5">
                    <Truck className="w-3.5 h-3.5" /> Delivery ({summary.deliveryOrders})
                  </span>
                  <span className="font-mono font-bold text-cream">
                    ₹{summary.deliveryRevenue.toLocaleString("en-IN")}
                  </span>
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-charcoal-light border border-cream/10 p-4">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-cream-muted block">
                Performance Averages
              </span>
              <div className="mt-1.5 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-cream-muted inline-flex items-center gap-1">
                    <TrendingUp className="w-3.5 h-3.5 text-gold" /> Avg Order Value
                  </span>
                  <span className="font-bold text-cream tabular-nums">
                    ₹{summary.averageOrderValue.toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-cream-muted">Avg Daily Revenue</span>
                  <span className="font-bold text-cream tabular-nums">
                    ₹{summary.averageDailyRevenue.toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-cream-muted inline-flex items-center gap-1">
                    <Award className="w-3.5 h-3.5 text-emerald-400" /> Best Day
                  </span>
                  <span className="font-semibold text-emerald-400 text-right">
                    {summary.bestPerformingDay
                      ? `${formatISTDateShort(summary.bestPerformingDay.date)} (₹${summary.bestPerformingDay.revenue.toLocaleString("en-IN")})`
                      : "—"}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Charts Row */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl bg-charcoal-light border border-cream/10 p-4">
              <h3 className="text-sm font-bold text-cream mb-3">
                Order Type Revenue Comparison
              </h3>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={orderTypeChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                    <XAxis dataKey="name" stroke="#a89b8c" fontSize={11} />
                    <YAxis stroke="#a89b8c" fontSize={11} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#1f1a17",
                        borderColor: "rgba(255,255,255,0.15)",
                        fontSize: "12px",
                        color: "#fbf3e7",
                      }}
                    />
                    <Bar dataKey="revenue" name="Revenue (₹)" fill="#f4b41a" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl bg-charcoal-light border border-cream/10 p-4">
              <h3 className="text-sm font-bold text-cream mb-3">
                Payment Method Breakdown (Paid vs Unpaid)
              </h3>
              {paymentChartData.length > 0 ? (
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={paymentChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                      <XAxis dataKey="method" stroke="#a89b8c" fontSize={11} />
                      <YAxis stroke="#a89b8c" fontSize={11} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "#1f1a17",
                          borderColor: "rgba(255,255,255,0.15)",
                          fontSize: "12px",
                          color: "#fbf3e7",
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: "11px" }} />
                      <Bar dataKey="paid" name="Paid (₹)" stackId="a" fill="#10b981" />
                      <Bar dataKey="unpaid" name="Unpaid (₹)" stackId="a" fill="#f59e0b" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="h-56 flex items-center justify-center text-xs text-cream-muted">
                  No payment records in selected period.
                </div>
              )}
            </div>
          </div>

          {/* Revenue Trend Chart for Monthly / Multi-day Custom Reports */}
          {mode !== "daily" && trendChartData.length > 0 && (
            <div className="rounded-xl bg-charcoal-light border border-cream/10 p-4">
              <h3 className="text-sm font-bold text-cream mb-3">
                Daily Revenue Trend
              </h3>
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={trendChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                    <XAxis dataKey="dateLabel" stroke="#a89b8c" fontSize={10} />
                    <YAxis stroke="#a89b8c" fontSize={11} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#1f1a17",
                        borderColor: "rgba(255,255,255,0.15)",
                        fontSize: "12px",
                        color: "#fbf3e7",
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="revenue"
                      name="Revenue (₹)"
                      stroke="#f4b41a"
                      fill="rgba(244, 180, 26, 0.2)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Payment & Item Sales Tables */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl bg-charcoal-light border border-cream/10 p-4 overflow-x-auto">
              <h3 className="text-sm font-bold text-cream mb-3">
                Payment Breakdown
              </h3>
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-cream/10 text-cream-muted uppercase text-[10px]">
                    <th className="py-2 pr-3">Method</th>
                    <th className="py-2 px-2 text-right">Orders</th>
                    <th className="py-2 px-2 text-right">Paid</th>
                    <th className="py-2 px-2 text-right">Unpaid</th>
                    <th className="py-2 pl-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {report.paymentBreakdown.length > 0 ? (
                    report.paymentBreakdown.map((p) => (
                      <tr key={p.method} className="border-b border-cream/5">
                        <td className="py-2 pr-3 font-semibold text-cream">{p.method}</td>
                        <td className="py-2 px-2 text-right tabular-nums">{p.orderCount}</td>
                        <td className="py-2 px-2 text-right text-emerald-400 tabular-nums">
                          ₹{p.paidAmount.toLocaleString("en-IN")}
                        </td>
                        <td className="py-2 px-2 text-right text-amber-300 tabular-nums">
                          ₹{p.unpaidAmount.toLocaleString("en-IN")}
                        </td>
                        <td className="py-2 pl-2 text-right font-bold text-gold tabular-nums">
                          ₹{p.totalAmount.toLocaleString("en-IN")}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-cream-muted">
                        No payment data for this period.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="rounded-xl bg-charcoal-light border border-cream/10 p-4 overflow-x-auto">
              <h3 className="text-sm font-bold text-cream mb-3">
                Top-Selling Food Items ({report.itemSalesBreakdown.length})
              </h3>
              <div className="max-h-72 overflow-y-auto">
                <table className="w-full text-xs text-left">
                  <thead className="sticky top-0 bg-charcoal-light">
                    <tr className="border-b border-cream/10 text-cream-muted uppercase text-[10px]">
                      <th className="py-2 pr-2">#</th>
                      <th className="py-2 pr-3">Item</th>
                      <th className="py-2 px-2 text-right">Qty</th>
                      <th className="py-2 px-2 text-right">Orders</th>
                      <th className="py-2 pl-2 text-right">Revenue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.itemSalesBreakdown.length > 0 ? (
                      report.itemSalesBreakdown.map((item) => (
                        <tr key={item.itemName} className="border-b border-cream/5">
                          <td className="py-2 pr-2 text-cream-muted">{item.rank}</td>
                          <td className="py-2 pr-3 font-semibold text-cream">{item.itemName}</td>
                          <td className="py-2 px-2 text-right font-bold text-gold tabular-nums">
                            {item.totalQuantity}
                          </td>
                          <td className="py-2 px-2 text-right tabular-nums">{item.orderCount}</td>
                          <td className="py-2 pl-2 text-right font-bold text-cream tabular-nums">
                            ₹{item.totalRevenue.toLocaleString("en-IN")}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-cream-muted">
                          No item sales in this period.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Daily Breakdown Table (Monthly & Custom) */}
          {mode !== "daily" && report.dailyBreakdown.length > 0 && (
            <div className="rounded-xl bg-charcoal-light border border-cream/10 p-4 overflow-x-auto">
              <h3 className="text-sm font-bold text-cream mb-3">
                Daily Breakdown ({report.dailyBreakdown.length} Days)
              </h3>
              <div className="max-h-80 overflow-y-auto">
                <table className="w-full text-xs text-left">
                  <thead className="sticky top-0 bg-charcoal-light">
                    <tr className="border-b border-cream/10 text-cream-muted uppercase text-[10px]">
                      <th className="py-2 pr-3">Date</th>
                      <th className="py-2 px-2 text-right">Orders</th>
                      <th className="py-2 px-2 text-right">Dine In</th>
                      <th className="py-2 px-2 text-right">Take Away</th>
                      <th className="py-2 px-2 text-right">Delivery</th>
                      <th className="py-2 px-2 text-right">Done</th>
                      <th className="py-2 px-2 text-right">Pend</th>
                      <th className="py-2 px-2 text-right">Canc</th>
                      <th className="py-2 px-2 text-right">Paid</th>
                      <th className="py-2 px-2 text-right">Unpaid</th>
                      <th className="py-2 pl-2 text-right">Revenue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.dailyBreakdown.map((d) => (
                      <tr key={d.date} className="border-b border-cream/5">
                        <td className="py-2 pr-3 font-semibold text-cream whitespace-nowrap">
                          {formatISTDateShort(d.date)}
                        </td>
                        <td className="py-2 px-2 text-right font-bold tabular-nums">{d.totalOrders}</td>
                        <td className="py-2 px-2 text-right text-gold tabular-nums">{d.dineInOrders}</td>
                        <td className="py-2 px-2 text-right text-takeaway tabular-nums">{d.takeAwayOrders}</td>
                        <td className="py-2 px-2 text-right text-chili tabular-nums">{d.deliveryOrders}</td>
                        <td className="py-2 px-2 text-right text-emerald-400 tabular-nums">{d.completedOrders}</td>
                        <td className="py-2 px-2 text-right tabular-nums">{d.pendingOrders}</td>
                        <td className="py-2 px-2 text-right text-red-400 tabular-nums">{d.cancelledOrders}</td>
                        <td className="py-2 px-2 text-right text-emerald-400 tabular-nums">
                          ₹{d.paidAmount.toLocaleString("en-IN")}
                        </td>
                        <td className="py-2 px-2 text-right text-amber-300 tabular-nums">
                          ₹{d.unpaidAmount.toLocaleString("en-IN")}
                        </td>
                        <td className="py-2 pl-2 text-right font-bold text-gold tabular-nums">
                          ₹{d.revenue.toLocaleString("en-IN")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Detailed Order Register Table */}
          <div className="rounded-xl bg-charcoal-light border border-cream/10 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-sm font-bold text-cream">
                Detailed Order Register ({reportOrders.length} Orders)
              </h3>
              {totalPages > 1 && (
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    disabled={ordersPage <= 1}
                    onClick={() => setOrdersPage((p) => Math.max(1, p - 1))}
                    className="p-1.5 rounded-lg bg-charcoal border border-cream/10 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-cream-muted">
                    Page {ordersPage} of {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={ordersPage >= totalPages}
                    onClick={() => setOrdersPage((p) => Math.min(totalPages, p + 1))}
                    className="p-1.5 rounded-lg bg-charcoal border border-cream/10 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-cream/10 text-cream-muted uppercase text-[10px]">
                    <th className="py-2 pr-3">Order #</th>
                    <th className="py-2 px-2">Type</th>
                    <th className="py-2 px-2">Customer</th>
                    <th className="py-2 px-2">Ordered (IST)</th>
                    <th className="py-2 px-2">Completed (IST)</th>
                    <th className="py-2 px-2">Items</th>
                    <th className="py-2 px-2">Payment</th>
                    <th className="py-2 px-2">Status</th>
                    <th className="py-2 pl-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedOrders.length > 0 ? (
                    pagedOrders.map((o) => {
                      const prefixed = formatPrefixedOrderNumber(
                        o.display_order_number || o.daily_order_number,
                        o.order_type,
                        o.order_number
                      );
                      return (
                        <tr key={o.id} className="border-b border-cream/5 align-top">
                          <td className="py-2.5 pr-3 whitespace-nowrap">
                            <span className="font-bold text-cream">#{prefixed}</span>
                            <span className="block text-[10px] font-mono text-cream-muted">
                              {o.order_number}
                            </span>
                          </td>
                          <td className="py-2.5 px-2 whitespace-nowrap">
                            {o.order_type === "dine_in"
                              ? "Dine In"
                              : o.order_type === "take_away"
                                ? "Take Away"
                                : "Delivery"}
                          </td>
                          <td className="py-2.5 px-2">
                            <span className="font-medium text-cream block">{o.customer_name}</span>
                            <span className="text-[10px] text-cream-muted font-mono">
                              {o.customer_phone || (o.table_number ? `Tbl ${o.table_number}` : "")}
                            </span>
                          </td>
                          <td className="py-2.5 px-2 whitespace-nowrap text-cream/85">
                            {formatOrderTimestampIST({
                              iso: o.created_at,
                              date: o.order_date,
                              time: o.order_time,
                            })}
                          </td>
                          <td className="py-2.5 px-2 whitespace-nowrap text-emerald-400">
                            {formatOrderTimestampIST({
                              iso: o.completed_at,
                              date: o.completed_date,
                              time: o.completed_time,
                            })}
                          </td>
                          <td className="py-2.5 px-2 max-w-[220px]">
                            {(o.items ?? [])
                              .map((i) => `${i.quantity}x ${i.item_name}`)
                              .join(", ")}
                          </td>
                          <td className="py-2.5 px-2 whitespace-nowrap">
                            <span className="block">{o.payment_method}</span>
                            <span
                              className={`text-[10px] font-bold ${
                                o.payment_status === "Paid"
                                  ? "text-emerald-400"
                                  : "text-amber-300"
                              }`}
                            >
                              {o.payment_status}
                            </span>
                          </td>
                          <td className="py-2.5 px-2 whitespace-nowrap">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                o.order_status === "Completed"
                                  ? "bg-emerald-500/15 text-emerald-400"
                                  : o.order_status === "Cancelled"
                                    ? "bg-red-500/15 text-red-400"
                                    : "bg-gold/15 text-gold"
                              }`}
                            >
                              {o.order_status}
                            </span>
                          </td>
                          <td className="py-2.5 pl-2 text-right font-bold text-gold whitespace-nowrap tabular-nums">
                            ₹{o.grand_total.toLocaleString("en-IN")}
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-cream-muted">
                        No orders match the selected report filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
