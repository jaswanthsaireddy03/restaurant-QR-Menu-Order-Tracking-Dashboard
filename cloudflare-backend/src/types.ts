import { z } from "zod";

export type OrderType = "delivery" | "dine_in" | "take_away";

export type OrderStatus =
  | "New"
  | "Accepted"
  | "Preparing"
  | "Ready"
  | "Out for Delivery"
  | "Completed"
  | "Cancelled";

export type PaymentMethod = "Cash" | "UPI" | "Card" | "Online";
export type PaymentStatus = "Pending" | "Paid" | "Failed" | "Refunded";
export type SyncStatus = "pending" | "synced" | "failed";

export interface Env {
  DB: D1Database;
  ORDERS_HUB: DurableObjectNamespace;
  ENVIRONMENT: string;
  GOOGLE_SPREADSHEET_ID: string;
  ALLOWED_ORIGINS: string;
  TAX_RATE_PERCENT?: string;
  DELIVERY_CHARGE_AMOUNT?: string;
  ADMIN_JWT_SECRET?: string;
  DASHBOARD_ACCESS_KEY?: string;
  GOOGLE_SERVICE_ACCOUNT_EMAIL?: string;
  GOOGLE_PRIVATE_KEY?: string;
}

export interface OrderItemRecord {
  id: string;
  order_id: string;
  menu_item_id: string | null;
  item_name: string;
  customizations?: string;
  quantity: number;
  unit_price: number;
  subtotal: number;
}

export interface OrderHistoryRecord {
  id: string;
  order_id: string;
  event_type: "completed" | "reopened" | "edited";
  previous_status: string;
  new_status: string;
  event_at: string;
  event_date: string;
  event_time: string;
  notes: string;
}

export const ORDER_TYPE_PREFIX: Record<OrderType, string> = {
  dine_in: "DI",
  take_away: "TA",
  delivery: "DL",
};

/**
 * Formats a daily order number with its order-type prefix (e.g. DI-001, TA-002, DL-003).
 * Preserves legacy QRT- identifiers and avoids double-prefixing already prefixed values.
 */
export function formatDisplayOrderNumber(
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

export interface OrderRecord {
  id: string;
  order_number: string;
  daily_order_number: string;
  display_order_number?: string;
  idempotency_key: string;
  order_type: OrderType;
  order_date: string;
  order_time: string;
  completed_at: string | null;
  completed_date: string;
  completed_time: string;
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
  payment_method: PaymentMethod;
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
  items: OrderItemRecord[];
  completion_history?: OrderHistoryRecord[];
}

export const ORDER_STATUSES: OrderStatus[] = [
  "New",
  "Accepted",
  "Preparing",
  "Ready",
  "Out for Delivery",
  "Completed",
  "Cancelled",
];

/**
 * Valid status transitions per order type.
 * Notice "Out for Delivery" applies strictly to delivery orders.
 */
export const ALLOWED_STATUSES_BY_TYPE: Record<OrderType, OrderStatus[]> = {
  delivery: [
    "New",
    "Accepted",
    "Preparing",
    "Ready",
    "Out for Delivery",
    "Completed",
    "Cancelled",
  ],
  dine_in: [
    "New",
    "Accepted",
    "Preparing",
    "Ready",
    "Completed",
    "Cancelled",
  ],
  take_away: [
    "New",
    "Accepted",
    "Preparing",
    "Ready",
    "Completed",
    "Cancelled",
  ],
};

export const CreateOrderSchema = z
  .object({
    idempotency_key: z.string().trim().min(8).max(128),
    order_type: z.enum(["delivery", "dine_in", "take_away", "takeaway"]).transform(
      (v): OrderType => (v === "takeaway" ? "take_away" : v)
    ),
    customer_name: z.string().trim().min(1, "Customer name is required").max(120),
    customer_phone: z.string().trim().max(30).optional().default(""),
    table_number: z.string().trim().max(20).optional().default(""),
    delivery_address: z.string().trim().max(300).optional().default(""),
    delivery_pincode: z.string().trim().max(20).optional().default(""),
    special_instructions: z.string().trim().max(500).optional().default(""),
    payment_method: z
      .enum(["Cash", "UPI", "Card", "Online"])
      .optional()
      .default("Cash"),
    discount: z.number().min(0).optional().default(0),
    items: z
      .array(
        z.object({
          menu_item_id: z.string().trim().optional().nullable(),
          name: z.string().trim().min(1).max(150),
          quantity: z.number().int().min(1).max(100),
        })
      )
      .min(1, "At least one item is required"),
  })
  .superRefine((data, ctx) => {
    if (data.order_type === "dine_in" && !data.table_number.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["table_number"],
        message: "Table number is required for dine-in orders",
      });
    }
    if (data.order_type === "delivery") {
      if (!data.delivery_address.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["delivery_address"],
          message: "Delivery address is required for delivery orders",
        });
      }
      if (!data.customer_phone.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["customer_phone"],
          message: "Phone number is required for delivery orders",
        });
      }
    }
    if (data.order_type === "take_away" && !data.customer_phone.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["customer_phone"],
        message: "Phone number is required for takeaway orders",
      });
    }
  });

export const UpdateOrderStatusSchema = z.object({
  order_status: z.enum([
    "New",
    "Accepted",
    "Preparing",
    "Ready",
    "Out for Delivery",
    "Completed",
    "Cancelled",
  ]),
  payment_status: z.enum(["Pending", "Paid", "Failed", "Refunded"]).optional(),
});

export const UpdateOrderSchema = z
  .object({
    customer_name: z.string().trim().min(1, "Customer name is required").max(120),
    customer_phone: z.string().trim().max(30).optional().default(""),
    order_type: z.enum(["delivery", "dine_in", "take_away"]),
    table_number: z.string().trim().max(20).optional().default(""),
    delivery_address: z.string().trim().max(300).optional().default(""),
    delivery_pincode: z.string().trim().max(20).optional().default(""),
    payment_method: z.enum(["Cash", "UPI", "Card", "Online"]),
    payment_status: z.enum(["Pending", "Paid", "Failed", "Refunded"]),
    special_instructions: z.string().trim().max(500).optional().default(""),
    discount: z.number().min(0).optional(),
    tax: z.number().min(0).optional(),
    delivery_charges: z.number().min(0).optional(),
    items: z
      .array(
        z.object({
          id: z.string().trim().optional(),
          menu_item_id: z.string().trim().optional().nullable(),
          item_name: z.string().trim().min(1, "Item name is required").max(150),
          customizations: z.string().trim().max(250).optional().default(""),
          quantity: z.number().int().min(1).max(200),
          unit_price: z.number().min(0),
        })
      )
      .min(1, "At least one item is required"),
  })
  .superRefine((data, ctx) => {
    if (data.order_type === "dine_in" && !data.table_number.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["table_number"],
        message: "Table number is required for dine-in orders",
      });
    }
    if (data.order_type === "delivery") {
      if (!data.delivery_address.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["delivery_address"],
          message: "Delivery address is required for delivery orders",
        });
      }
      if (!data.customer_phone.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["customer_phone"],
          message: "Phone number is required for delivery orders",
        });
      }
    }
    if (data.order_type === "take_away" && !data.customer_phone.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["customer_phone"],
        message: "Phone number is required for take away orders",
      });
    }
  });

export const ReopenOrderSchema = z.object({
  target_status: z
    .enum(["New", "Accepted", "Preparing", "Ready", "Out for Delivery"])
    .optional()
    .default("Preparing"),
  reason: z.string().trim().max(300).optional().default(""),
});
