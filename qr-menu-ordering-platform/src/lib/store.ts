import { create } from "zustand";

export interface CartItem {
  id?: string;
  name: string;
  price: number;
  quantity: number;
}

export type OrderType = "dine_in" | "delivery" | "take_away";
export type PaymentMethod = "Cash" | "UPI" | "Card";
export type ViewType = "menu" | "checkout" | "confirmation";

export const ORDER_TYPE_PREFIX: Record<OrderType, string> = {
  dine_in: "DI",
  take_away: "TA",
  delivery: "DL",
};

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

export interface ConfirmedOrderSummary {
  orderNumber: string;
  dailyOrderNumber: string;
  displayOrderNumber: string;
  orderType: OrderType;
  orderStatus: string;
  paymentMethod: string;
  paymentStatus: string;
  grandTotal: number;
  subtotal: number;
  tax: number;
  deliveryCharges: number;
  discount: number;
  sheetsSyncStatus: string;
}

function makeIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `ord-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

interface OrderState {
  // ── Cart ──────────────────────────────────────────────
  items: CartItem[];
  addItem: (name: string, price: number, id?: string) => void;
  removeItem: (name: string) => void;
  setQuantity: (name: string, quantity: number) => void;
  clearCart: () => void;

  // ── Navigation ────────────────────────────────────────
  currentView: ViewType;
  setCurrentView: (view: ViewType) => void;

  // ── Order details ─────────────────────────────────────
  orderType: OrderType | null;
  setOrderType: (type: OrderType | null) => void;
  customerName: string;
  setCustomerName: (val: string) => void;
  tableNumber: string;
  setTableNumber: (val: string) => void;
  deliveryAddress: string;
  setDeliveryAddress: (val: string) => void;
  deliveryPincode: string;
  setDeliveryPincode: (val: string) => void;
  contactNumber: string;
  setContactNumber: (val: string) => void;
  specialInstructions: string;
  setSpecialInstructions: (val: string) => void;
  paymentMethod: PaymentMethod;
  setPaymentMethod: (val: PaymentMethod) => void;
  idempotencyKey: string;
  regenerateIdempotencyKey: () => void;

  // ── Result ────────────────────────────────────────────
  orderId: string | null;
  setOrderId: (id: string) => void;
  confirmedOrder: ConfirmedOrderSummary | null;
  setConfirmedOrder: (summary: ConfirmedOrderSummary | null) => void;
  webhookError: boolean;
  setWebhookError: (val: boolean) => void;

  // ── Cart sheet ────────────────────────────────────────
  cartSheetOpen: boolean;
  setCartSheetOpen: (open: boolean) => void;

  // ── Reset ─────────────────────────────────────────────
  resetOrder: () => void;
}

export const useOrderStore = create<OrderState>((set) => ({
  // Cart
  items: [],
  addItem: (name, price, id) =>
    set((state) => {
      const existing = state.items.find((i) => i.name === name);
      if (existing) {
        return {
          items: state.items.map((i) =>
            i.name === name ? { ...i, quantity: i.quantity + 1 } : i
          ),
        };
      }
      return { items: [...state.items, { id, name, price, quantity: 1 }] };
    }),
  removeItem: (name) =>
    set((state) => ({
      items: state.items.filter((i) => i.name !== name),
    })),
  setQuantity: (name, quantity) =>
    set((state) => {
      if (quantity <= 0) {
        return { items: state.items.filter((i) => i.name !== name) };
      }
      return {
        items: state.items.map((i) =>
          i.name === name ? { ...i, quantity } : i
        ),
      };
    }),
  clearCart: () => set({ items: [], idempotencyKey: makeIdempotencyKey() }),

  // Navigation
  currentView: "menu",
  setCurrentView: (view) => set({ currentView: view }),

  // Order details
  orderType: null,
  setOrderType: (type) => set({ orderType: type }),
  customerName: "",
  setCustomerName: (val) => set({ customerName: val }),
  tableNumber: "",
  setTableNumber: (val) => set({ tableNumber: val }),
  deliveryAddress: "",
  setDeliveryAddress: (val) => set({ deliveryAddress: val }),
  deliveryPincode: "",
  setDeliveryPincode: (val) => set({ deliveryPincode: val }),
  contactNumber: "",
  setContactNumber: (val) => set({ contactNumber: val }),
  specialInstructions: "",
  setSpecialInstructions: (val) => set({ specialInstructions: val }),
  paymentMethod: "Cash",
  setPaymentMethod: (val) => set({ paymentMethod: val }),
  idempotencyKey: makeIdempotencyKey(),
  regenerateIdempotencyKey: () => set({ idempotencyKey: makeIdempotencyKey() }),

  // Result
  orderId: null,
  setOrderId: (id) => set({ orderId: id }),
  confirmedOrder: null,
  setConfirmedOrder: (summary) => set({ confirmedOrder: summary }),
  webhookError: false,
  setWebhookError: (val) => set({ webhookError: val }),

  // Cart sheet
  cartSheetOpen: false,
  setCartSheetOpen: (open) => set({ cartSheetOpen: open }),

  // Reset
  resetOrder: () =>
    set({
      items: [],
      currentView: "menu",
      orderType: null,
      customerName: "",
      tableNumber: "",
      deliveryAddress: "",
      deliveryPincode: "",
      contactNumber: "",
      specialInstructions: "",
      paymentMethod: "Cash",
      idempotencyKey: makeIdempotencyKey(),
      orderId: null,
      confirmedOrder: null,
      webhookError: false,
      cartSheetOpen: false,
    }),
}));
