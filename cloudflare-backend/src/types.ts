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
  quantity: number;
  unit_price: number;
  subtotal: number;
}

export interface OrderRecord {
  id: string;
  order_number: string;
  daily_order_number: string;
  idempotency_key: string;
  order_type: OrderType;
  order_date: string;
  order_time: string;
  completed_at: string | null;
  completed_date: string;
  completed_time: string;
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
