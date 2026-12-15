import type { BackendOrderDto } from "@/types/order";

export type ReportMode = "daily" | "monthly" | "custom";

export interface DailyBreakdownEntry {
  date: string;
  totalOrders: number;
  dineInOrders: number;
  takeAwayOrders: number;
  deliveryOrders: number;
  completedOrders: number;
  pendingOrders: number;
  cancelledOrders: number;
  revenue: number;
  dineInRevenue: number;
  takeAwayRevenue: number;
  deliveryRevenue: number;
  paidAmount: number;
  unpaidAmount: number;
}

export interface PaymentBreakdownEntry {
  method: string;
  orderCount: number;
  paidCount: number;
  unpaidCount: number;
  cancelledCount: number;
  paidAmount: number;
  unpaidAmount: number;
  totalAmount: number;
}

export interface ItemSalesBreakdownEntry {
  rank: number;
  itemName: string;
  totalQuantity: number;
  orderCount: number;
  totalRevenue: number;
  averagePrice: number;
}

export interface ReportSummary {
  totalOrders: number;
  dineInOrders: number;
  takeAwayOrders: number;
  deliveryOrders: number;
  completedOrders: number;
  pendingOrders: number;
  cancelledOrders: number;
  paidOrders: number;
  unpaidOrders: number;
  totalRevenue: number;
  dineInRevenue: number;
  takeAwayRevenue: number;
  deliveryRevenue: number;
  paidRevenue: number;
  unpaidAmount: number;
  averageOrderValue: number;
  averageDailyRevenue: number;
  bestPerformingDay: {
    date: string;
    revenue: number;
    orders: number;
  } | null;
}

export interface OrderReportResponse {
  period: {
    mode: ReportMode;
    startDate: string;
    endDate: string;
    month?: string;
    label: string;
    generatedAt: string;
    generatedAtIST: string;
  };
  filters: {
    orderType: string;
    orderStatus: string;
    paymentStatus: string;
    paymentMethod: string;
    search: string;
  };
  summary: ReportSummary;
  dailyBreakdown: DailyBreakdownEntry[];
  paymentBreakdown: PaymentBreakdownEntry[];
  itemSalesBreakdown: ItemSalesBreakdownEntry[];
  orders: BackendOrderDto[];
}
