export type OrderType = "dine_in" | "delivery" | "take_away";

export type OrderStatus =
  | "New"
  | "Accepted"
  | "Preparing"
  | "Ready"
  | "Out for Delivery"
  | "Completed"
  | "Cancelled";

export type PaymentStatus = "Pending" | "Paid" | "Failed" | "Refunded";
export type SyncStatus = "pending" | "synced" | "failed";

export interface OrderItem {
  id?: string;
  name: string;
  price: number;
  quantity: number;
  subtotal: number;
}

export interface Order {
  id: string;
  orderNumber: string;
  dailyOrderNumber: string;
  orderType: OrderType;
  orderDate: string;
  orderTime: string;
  completedAt: string | null;
  completedDate: string;
  completedTime: string;
  customerName: string;
  phoneNumber: string;
  tableNumber: string;
  deliveryAddress: string;
  deliveryPincode: string;
  totalItemCount: number;
  subtotal: number;
  tax: number;
  deliveryCharges: number;
  discount: number;
  totalAmount: number;
  paymentMethod: string;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  specialInstructions: string;
  sheetsTab: string;
  sheetsSyncStatus: SyncStatus;
  sheetsSyncAttempts: number;
  sheetsLastError: string;
  sheetsSyncedAt: string | null;
  createdAt: string;
  updatedAt: string;
  items: OrderItem[];
  isNew?: boolean;
}

export interface OrderCounts {
  total: number;
  byStatus: Record<string, number>;
  activeByType: Record<OrderType, number>;
}

export const ORDER_STATUS_FLOW: Record<OrderType, OrderStatus[]> = {
  delivery: [
    "New",
    "Accepted",
    "Preparing",
    "Ready",
    "Out for Delivery",
    "Completed",
    "Cancelled",
  ],
  dine_in: ["New", "Accepted", "Preparing", "Ready", "Completed", "Cancelled"],
  take_away: ["New", "Accepted", "Preparing", "Ready", "Completed", "Cancelled"],
};

export interface BackendOrderDto {
  id: string;
  order_number: string;
  daily_order_number?: string;
  order_type: OrderType;
  order_date: string;
  order_time: string;
  completed_at?: string | null;
  completed_date?: string;
  completed_time?: string;
  customer_name: string;
  customer_phone: string;
  table_number: string;
  delivery_address: string;
  delivery_pincode: string;
  total_item_count: number;
  subtotal: number;
  tax: number;
  delivery_charges: number;
  discount: number;
  grand_total: number;
  payment_method: string;
  payment_status: PaymentStatus;
  order_status: OrderStatus;
  special_instructions: string;
  sheets_tab: string;
  sheets_sync_status: SyncStatus;
  sheets_sync_attempts: number;
  sheets_last_error: string;
  sheets_synced_at: string | null;
  created_at: string;
  updated_at: string;
  items: Array<{
    id: string;
    item_name: string;
    quantity: number;
    unit_price: number;
    subtotal: number;
  }>;
}

export function mapBackendOrder(dto: BackendOrderDto, isNew = false): Order {
  return {
    id: dto.id,
    orderNumber: dto.order_number,
    dailyOrderNumber: dto.daily_order_number || dto.order_number,
    orderType: dto.order_type,
    orderDate: dto.order_date,
    orderTime: dto.order_time,
    completedAt: dto.completed_at ?? null,
    completedDate: dto.completed_date || "",
    completedTime: dto.completed_time || "",
    customerName: dto.customer_name,
    phoneNumber: dto.customer_phone || "",
    tableNumber: dto.table_number || "",
    deliveryAddress: dto.delivery_address || "",
    deliveryPincode: dto.delivery_pincode || "",
    totalItemCount: dto.total_item_count,
    subtotal: dto.subtotal,
    tax: dto.tax,
    deliveryCharges: dto.delivery_charges,
    discount: dto.discount,
    totalAmount: dto.grand_total,
    paymentMethod: dto.payment_method,
    paymentStatus: dto.payment_status,
    orderStatus: dto.order_status,
    specialInstructions: dto.special_instructions || "",
    sheetsTab: dto.sheets_tab,
    sheetsSyncStatus: dto.sheets_sync_status,
    sheetsSyncAttempts: dto.sheets_sync_attempts,
    sheetsLastError: dto.sheets_last_error || "",
    sheetsSyncedAt: dto.sheets_synced_at,
    createdAt: dto.created_at,
    updatedAt: dto.updated_at,
    items: (dto.items ?? []).map((item) => ({
      id: item.id,
      name: item.item_name,
      price: item.unit_price,
      quantity: item.quantity,
      subtotal: item.subtotal,
    })),
    isNew,
  };
}
