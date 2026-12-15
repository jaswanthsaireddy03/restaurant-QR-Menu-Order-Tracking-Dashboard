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
  menuItemId?: string | null;
  name: string;
  customizations?: string;
  price: number;
  quantity: number;
  subtotal: number;
}

export interface OrderCompletionHistoryEntry {
  id: string;
  orderId: string;
  eventType: "completed" | "reopened" | "edited";
  previousStatus: string;
  newStatus: string;
  eventAt: string;
  eventDate: string;
  eventTime: string;
  notes: string;
}

export interface UpdateOrderPayload {
  customer_name: string;
  customer_phone: string;
  order_type: OrderType;
  table_number: string;
  delivery_address: string;
  delivery_pincode: string;
  payment_method: "Cash" | "UPI" | "Card" | "Online";
  payment_status: PaymentStatus;
  special_instructions: string;
  discount: number;
  tax: number;
  delivery_charges: number;
  items: Array<{
    id?: string;
    menu_item_id?: string | null;
    item_name: string;
    customizations: string;
    quantity: number;
    unit_price: number;
  }>;
}

export const ORDER_TYPE_PREFIX: Record<OrderType, string> = {
  dine_in: "DI",
  take_away: "TA",
  delivery: "DL",
};

/**
 * Formats a daily order number with its order-type prefix (e.g. DI-001, TA-002, DL-003).
 * Ensures both new and historical orders display the correct prefix based on order type.
 */
export function formatPrefixedOrderNumber(
  dailyOrderNumber: string | null | undefined,
  orderType: OrderType,
  fallbackOrderNumber?: string
): string {
  const raw = (dailyOrderNumber ?? "").trim();
  if (!raw) {
    return fallbackOrderNumber ?? "";
  }
  if (raw.startsWith("QRT-")) {
    return raw;
  }
  const prefixedMatch = raw.match(/^(DI|TA|DL)-(.+)$/i);
  if (prefixedMatch) {
    const numPart = /^\d+$/.test(prefixedMatch[2])
      ? prefixedMatch[2].padStart(3, "0")
      : prefixedMatch[2];
    return `${prefixedMatch[1].toUpperCase()}-${numPart}`;
  }
  const prefix = ORDER_TYPE_PREFIX[orderType] ?? "ORD";
  const normalizedNum = /^\d+$/.test(raw) ? raw.padStart(3, "0") : raw;
  return `${prefix}-${normalizedNum}`;
}

export function formatOrderNumberDisplay(
  order?: Pick<Order, "displayOrderNumber" | "dailyOrderNumber" | "orderType" | "orderNumber"> | null
): string {
  if (!order) return "";
  const formatted =
    order.displayOrderNumber ||
    formatPrefixedOrderNumber(order.dailyOrderNumber, order.orderType, order.orderNumber);
  if (!formatted) return "";
  return formatted.startsWith("QRT-") ? formatted : `#${formatted}`;
}

export interface Order {
  id: string;
  orderNumber: string;
  dailyOrderNumber: string;
  displayOrderNumber: string;
  orderType: OrderType;
  orderDate: string;
  orderTime: string;
  completedAt: string | null;
  completedDate: string;
  completedTime: string;
  firstCompletedAt?: string | null;
  reopenedAt?: string | null;
  reopenCount?: number;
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
  completionHistory?: OrderCompletionHistoryEntry[];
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
  display_order_number?: string;
  idempotency_key?: string;
  order_type: OrderType;
  order_date: string;
  order_time: string;
  completed_at?: string | null;
  completed_date?: string;
  completed_time?: string;
  first_completed_at?: string | null;
  reopened_at?: string | null;
  reopen_count?: number;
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
    order_id?: string;
    menu_item_id?: string | null;
    item_name: string;
    customizations?: string;
    quantity: number;
    unit_price: number;
    subtotal: number;
  }>;
  completion_history?: Array<{
    id: string;
    order_id: string;
    event_type: "completed" | "reopened" | "edited";
    previous_status: string;
    new_status: string;
    event_at: string;
    event_date: string;
    event_time: string;
    notes: string;
  }>;
}

export function mapBackendOrder(dto: BackendOrderDto, isNew = false): Order {
  const dailyOrderNumber = dto.daily_order_number || dto.order_number;
  const displayOrderNumber = formatPrefixedOrderNumber(
    dto.display_order_number || dto.daily_order_number,
    dto.order_type,
    dto.order_number
  );
  return {
    id: dto.id,
    orderNumber: dto.order_number,
    dailyOrderNumber,
    displayOrderNumber,
    orderType: dto.order_type,
    orderDate: dto.order_date,
    orderTime: dto.order_time,
    completedAt: dto.completed_at ?? null,
    completedDate: dto.completed_date || "",
    completedTime: dto.completed_time || "",
    firstCompletedAt: dto.first_completed_at ?? null,
    reopenedAt: dto.reopened_at ?? null,
    reopenCount: dto.reopen_count ?? 0,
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
      menuItemId: item.menu_item_id ?? null,
      name: item.item_name,
      customizations: item.customizations || "",
      price: item.unit_price,
      quantity: item.quantity,
      subtotal: item.subtotal,
    })),
    completionHistory: (dto.completion_history ?? []).map((h) => ({
      id: h.id,
      orderId: h.order_id,
      eventType: h.event_type,
      previousStatus: h.previous_status,
      newStatus: h.new_status,
      eventAt: h.event_at,
      eventDate: h.event_date,
      eventTime: h.event_time,
      notes: h.notes,
    })),
    isNew,
  };
}
