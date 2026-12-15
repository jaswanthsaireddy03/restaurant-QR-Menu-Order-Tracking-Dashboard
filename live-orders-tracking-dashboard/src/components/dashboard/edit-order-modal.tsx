"use client";

import { useEffect, useMemo, useState } from "react";
import { dashboardFetch } from "@/lib/api";
import {
  formatOrderNumberDisplay,
  type Order,
  type OrderType,
  type PaymentStatus,
  type UpdateOrderPayload,
} from "@/types/order";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Plus,
  Trash2,
  Save,
  X,
  IndianRupee,
  AlertCircle,
  Minus,
  UtensilsCrossed,
  Package,
  Truck,
} from "lucide-react";

interface MenuItemOption {
  id: string;
  name: string;
  price: number;
  categoryName: string;
}

interface EditableLineItem {
  key: string;
  id?: string;
  menuItemId?: string | null;
  itemName: string;
  customizations: string;
  quantity: number;
  unitPrice: number;
}

interface EditOrderModalProps {
  order: Order | null;
  open: boolean;
  onClose: () => void;
  onSave: (
    orderId: string,
    payload: UpdateOrderPayload
  ) => Promise<{ ok: boolean; error?: string }>;
}

const PAYMENT_METHODS: Array<"Cash" | "UPI" | "Card" | "Online"> = [
  "Cash",
  "UPI",
  "Card",
  "Online",
];

const PAYMENT_STATUSES: PaymentStatus[] = ["Pending", "Paid", "Failed", "Refunded"];

export function EditOrderModal({ order, open, onClose, onSave }: EditOrderModalProps) {
  const [saving, setSaving] = useState(false);

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && !saving && onClose()}>
      <DialogContent className="bg-charcoal-light border-cream/15 text-cream max-w-2xl max-h-[92vh] overflow-y-auto">
        {order && open && (
          <EditOrderForm
            key={`${order.id}-${order.updatedAt}`}
            order={order}
            saving={saving}
            setSaving={setSaving}
            onClose={onClose}
            onSave={onSave}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

interface EditOrderFormProps {
  order: Order;
  saving: boolean;
  setSaving: (val: boolean) => void;
  onClose: () => void;
  onSave: (
    orderId: string,
    payload: UpdateOrderPayload
  ) => Promise<{ ok: boolean; error?: string }>;
}

function EditOrderForm({ order, saving, setSaving, onClose, onSave }: EditOrderFormProps) {
  const [customerName, setCustomerName] = useState(order.customerName);
  const [phoneNumber, setPhoneNumber] = useState(order.phoneNumber);
  const [orderType, setOrderType] = useState<OrderType>(order.orderType);
  const [tableNumber, setTableNumber] = useState(order.tableNumber);
  const [deliveryAddress, setDeliveryAddress] = useState(order.deliveryAddress);
  const [deliveryPincode, setDeliveryPincode] = useState(order.deliveryPincode);
  const [paymentMethod, setPaymentMethod] = useState<"Cash" | "UPI" | "Card" | "Online">(
    (["Cash", "UPI", "Card", "Online"].includes(order.paymentMethod)
      ? order.paymentMethod
      : "Cash") as "Cash" | "UPI" | "Card" | "Online"
  );
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>(order.paymentStatus);
  const [specialInstructions, setSpecialInstructions] = useState(order.specialInstructions);
  const [discount, setDiscount] = useState<string>(String(order.discount ?? 0));
  const [tax, setTax] = useState<string>(String(order.tax ?? 0));
  const [deliveryCharges, setDeliveryCharges] = useState<string>(
    String(order.deliveryCharges ?? 0)
  );
  const [items, setItems] = useState<EditableLineItem[]>(() =>
    order.items.map((it, idx) => ({
      key: it.id || `item-${idx}`,
      id: it.id,
      menuItemId: it.menuItemId ?? null,
      itemName: it.name,
      customizations: it.customizations || "",
      quantity: it.quantity,
      unitPrice: it.price,
    }))
  );

  const [menuOptions, setMenuOptions] = useState<MenuItemOption[]>([]);
  const [selectedMenuId, setSelectedMenuId] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    dashboardFetch("/api/menu")
      .then((res) => (res.ok ? res.json() : []))
      .then((cats: Array<{ name: string; items: Array<{ id: string; name: string; price: number }> }>) => {
        if (cancelled || !Array.isArray(cats)) return;
        const flat: MenuItemOption[] = [];
        for (const cat of cats) {
          for (const mi of cat.items ?? []) {
            flat.push({
              id: mi.id,
              name: mi.name,
              price: mi.price,
              categoryName: cat.name,
            });
          }
        }
        setMenuOptions(flat);
        if (flat.length > 0) setSelectedMenuId(flat[0].id);
      })
      .catch(() => {
        // Ignore if menu lookup fails; custom item entry still works
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const subtotal = useMemo(
    () =>
      Math.round(
        items.reduce((sum, i) => sum + (Number(i.quantity) || 0) * (Number(i.unitPrice) || 0), 0) *
          100
      ) / 100,
    [items]
  );

  const parsedTax = Math.max(0, Number(tax) || 0);
  const parsedDelivery = orderType === "delivery" ? Math.max(0, Number(deliveryCharges) || 0) : 0;
  const parsedDiscount = Math.min(Math.max(0, Number(discount) || 0), subtotal);
  const grandTotal = Math.max(
    0,
    Math.round((subtotal + parsedTax + parsedDelivery - parsedDiscount) * 100) / 100
  );

  const handleAddFromMenu = () => {
    const found = menuOptions.find((m) => m.id === selectedMenuId);
    if (!found) return;
    setItems((prev) => [
      ...prev,
      {
        key: `new-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        menuItemId: found.id,
        itemName: found.name,
        customizations: "",
        quantity: 1,
        unitPrice: found.price,
      },
    ]);
  };

  const handleAddCustomItem = () => {
    setItems((prev) => [
      ...prev,
      {
        key: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        menuItemId: null,
        itemName: "",
        customizations: "",
        quantity: 1,
        unitPrice: 0,
      },
    ]);
  };

  const handleItemChange = (key: string, patch: Partial<EditableLineItem>) => {
    setItems((prev) => prev.map((it) => (it.key === key ? { ...it, ...patch } : it)));
  };

  const handleRemoveItem = (key: string) => {
    if (items.length <= 1) {
      setError("An order must contain at least one item.");
      return;
    }
    setItems((prev) => prev.filter((it) => it.key !== key));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError(null);

    if (!customerName.trim()) {
      setError("Customer name is required.");
      return;
    }
    if (orderType === "dine_in" && !tableNumber.trim()) {
      setError("Table number is required for Dine In orders.");
      return;
    }
    if (orderType === "delivery") {
      if (!deliveryAddress.trim()) {
        setError("Delivery address is required for Delivery orders.");
        return;
      }
      if (!phoneNumber.trim()) {
        setError("Phone number is required for Delivery orders.");
        return;
      }
    }
    if (orderType === "take_away" && !phoneNumber.trim()) {
      setError("Phone number is required for Take Away orders.");
      return;
    }
    if (items.length === 0) {
      setError("At least one item is required.");
      return;
    }
    for (const item of items) {
      if (!item.itemName.trim()) {
        setError("All items must have an item name.");
        return;
      }
      if (!Number.isInteger(item.quantity) || item.quantity < 1) {
        setError(`Quantity for "${item.itemName}" must be at least 1.`);
        return;
      }
      if (Number(item.unitPrice) < 0 || Number.isNaN(Number(item.unitPrice))) {
        setError(`Price for "${item.itemName}" must be 0 or greater.`);
        return;
      }
    }

    setSaving(true);
    try {
      const result = await onSave(order.id, {
        customer_name: customerName.trim(),
        customer_phone: phoneNumber.trim(),
        order_type: orderType,
        table_number: orderType === "dine_in" ? tableNumber.trim() : "",
        delivery_address: orderType === "delivery" ? deliveryAddress.trim() : "",
        delivery_pincode: orderType === "delivery" ? deliveryPincode.trim() : "",
        payment_method: paymentMethod,
        payment_status: paymentStatus,
        special_instructions: specialInstructions.trim(),
        discount: parsedDiscount,
        tax: parsedTax,
        delivery_charges: parsedDelivery,
        items: items.map((it) => ({
          ...(it.id ? { id: it.id } : {}),
          menu_item_id: it.menuItemId ?? null,
          item_name: it.itemName.trim(),
          customizations: it.customizations.trim(),
          quantity: it.quantity,
          unit_price: Number(it.unitPrice) || 0,
        })),
      });

      if (!result.ok) {
        setError(result.error || "Failed to save order changes.");
      } else {
        onClose();
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center justify-between gap-2 text-lg">
          <span>
            Edit Order {formatOrderNumberDisplay(order)}{" "}
            <span className="text-xs font-mono text-cream-muted ml-1">
              ({order.orderNumber})
            </span>
          </span>
        </DialogTitle>
        <DialogDescription className="text-xs text-cream-muted">
          Update customer details, ordered items, pricing, customizations, or payment details. Original order number and creation timestamp are preserved.
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-4 text-xs mt-1">
        {error && (
          <div className="rounded-xl bg-chili/15 border border-chili/40 p-3 flex items-start gap-2 text-cream">
            <AlertCircle className="w-4 h-4 text-chili shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Order Type Selector */}
        <div className="rounded-xl bg-charcoal p-3.5 border border-cream/10 space-y-3">
          <span className="text-[11px] font-bold uppercase tracking-wider text-cream-muted block">
            Order Type &amp; Customer Details
          </span>

          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { key: "dine_in", label: "Dine In", icon: UtensilsCrossed },
                { key: "take_away", label: "Take Away", icon: Package },
                { key: "delivery", label: "Delivery", icon: Truck },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const active = orderType === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setOrderType(t.key)}
                  className={`h-9 rounded-lg border font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    active
                      ? "bg-gold/15 border-gold/40 text-gold"
                      : "bg-charcoal-light border-cream/10 text-cream-muted hover:text-cream"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-semibold text-cream-muted block mb-1">
                Customer Name *
              </label>
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                required
                className="w-full h-9 rounded-lg bg-charcoal-light border border-cream/15 px-2.5 text-xs text-cream focus:outline-none focus:border-gold"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-cream-muted block mb-1">
                Phone Number {orderType === "dine_in" ? "(optional)" : "*"}
              </label>
              <input
                type="text"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                className="w-full h-9 rounded-lg bg-charcoal-light border border-cream/15 px-2.5 text-xs font-mono text-cream focus:outline-none focus:border-gold"
              />
            </div>
          </div>

          {orderType === "dine_in" && (
            <div>
              <label className="text-[11px] font-semibold text-cream-muted block mb-1">
                Table Number *
              </label>
              <input
                type="text"
                value={tableNumber}
                onChange={(e) => setTableNumber(e.target.value)}
                placeholder="e.g. T4"
                className="w-full h-9 rounded-lg bg-charcoal-light border border-cream/15 px-2.5 text-xs text-cream focus:outline-none focus:border-gold"
              />
            </div>
          )}

          {orderType === "delivery" && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="text-[11px] font-semibold text-cream-muted block mb-1">
                  Delivery Address *
                </label>
                <input
                  type="text"
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  className="w-full h-9 rounded-lg bg-charcoal-light border border-cream/15 px-2.5 text-xs text-cream focus:outline-none focus:border-gold"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-cream-muted block mb-1">
                  PIN Code
                </label>
                <input
                  type="text"
                  value={deliveryPincode}
                  onChange={(e) => setDeliveryPincode(e.target.value)}
                  className="w-full h-9 rounded-lg bg-charcoal-light border border-cream/15 px-2.5 text-xs font-mono text-cream focus:outline-none focus:border-gold"
                />
              </div>
            </div>
          )}
        </div>

        {/* Ordered Items & Customizations */}
        <div className="rounded-xl bg-charcoal p-3.5 border border-cream/10 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-cream-muted">
              Ordered Items ({items.reduce((s, i) => s + i.quantity, 0)})
            </span>

            <div className="flex flex-wrap items-center gap-1.5">
              {menuOptions.length > 0 && (
                <>
                  <select
                    aria-label="Select menu item to add"
                    value={selectedMenuId}
                    onChange={(e) => setSelectedMenuId(e.target.value)}
                    className="h-8 rounded-lg bg-charcoal-light border border-cream/15 px-2 text-[11px] text-cream max-w-[180px] focus:outline-none focus:border-gold"
                  >
                    {menuOptions.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} (₹{m.price})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleAddFromMenu}
                    className="h-8 px-2.5 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/30 text-gold font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Menu Item
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={handleAddCustomItem}
                className="h-8 px-2.5 rounded-lg bg-charcoal-light hover:bg-cream/10 border border-cream/15 text-cream font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Custom / Add-on
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            {items.map((item) => (
              <div
                key={item.key}
                className="rounded-lg bg-charcoal-light border border-cream/10 p-2.5 space-y-2"
              >
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                  <div className="sm:col-span-5">
                    <label className="text-[10px] text-cream-muted block mb-0.5">
                      Item Name
                    </label>
                    <input
                      type="text"
                      value={item.itemName}
                      onChange={(e) =>
                        handleItemChange(item.key, { itemName: e.target.value })
                      }
                      placeholder="Item name"
                      className="w-full h-8 rounded bg-charcoal border border-cream/15 px-2 text-xs text-cream focus:outline-none focus:border-gold"
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <label className="text-[10px] text-cream-muted block mb-0.5">
                      Qty
                    </label>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label="Decrease quantity"
                        onClick={() =>
                          handleItemChange(item.key, {
                            quantity: Math.max(1, item.quantity - 1),
                          })
                        }
                        className="h-8 w-7 rounded bg-charcoal border border-cream/15 flex items-center justify-center hover:border-gold cursor-pointer"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <input
                        type="number"
                        min={1}
                        max={200}
                        value={item.quantity}
                        onChange={(e) =>
                          handleItemChange(item.key, {
                            quantity: Math.max(1, parseInt(e.target.value || "1", 10)),
                          })
                        }
                        className="w-12 h-8 rounded bg-charcoal border border-cream/15 text-center text-xs font-bold text-cream focus:outline-none focus:border-gold"
                      />
                      <button
                        type="button"
                        aria-label="Increase quantity"
                        onClick={() =>
                          handleItemChange(item.key, {
                            quantity: item.quantity + 1,
                          })
                        }
                        className="h-8 w-7 rounded bg-charcoal border border-cream/15 flex items-center justify-center hover:border-gold cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  <div className="sm:col-span-3">
                    <label className="text-[10px] text-cream-muted block mb-0.5">
                      Unit Price (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={item.unitPrice}
                      onChange={(e) =>
                        handleItemChange(item.key, {
                          unitPrice: Math.max(0, parseFloat(e.target.value || "0")),
                        })
                      }
                      className="w-full h-8 rounded bg-charcoal border border-cream/15 px-2 text-xs font-mono text-cream focus:outline-none focus:border-gold"
                    />
                  </div>

                  <div className="sm:col-span-1 flex items-end justify-between sm:justify-end h-full pt-3">
                    <button
                      type="button"
                      onClick={() => handleRemoveItem(item.key)}
                      title="Remove item"
                      className="h-8 w-8 rounded bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 text-red-400 flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <input
                    type="text"
                    value={item.customizations}
                    onChange={(e) =>
                      handleItemChange(item.key, { customizations: e.target.value })
                    }
                    placeholder="Add-ons / customizations (e.g. Extra cheese, Less spicy)"
                    className="flex-1 h-7 rounded bg-charcoal border border-cream/10 px-2 text-[11px] text-cream placeholder:text-cream-muted/50 focus:outline-none focus:border-gold"
                  />
                  <span className="text-[11px] font-mono font-bold text-gold shrink-0">
                    Subtotal: ₹{(item.quantity * item.unitPrice).toLocaleString("en-IN")}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Payment, Charges & Instructions */}
        <div className="rounded-xl bg-charcoal p-3.5 border border-cream/10 space-y-3">
          <span className="text-[11px] font-bold uppercase tracking-wider text-cream-muted block">
            Payment, Charges &amp; Instructions
          </span>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-semibold text-cream-muted block mb-1">
                Payment Method
              </label>
              <select
                aria-label="Edit payment method"
                value={paymentMethod}
                onChange={(e) =>
                  setPaymentMethod(e.target.value as "Cash" | "UPI" | "Card" | "Online")
                }
                className="w-full h-9 rounded-lg bg-charcoal-light border border-cream/15 px-2.5 text-xs text-cream focus:outline-none focus:border-gold"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm} value={pm}>
                    {pm}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-cream-muted block mb-1">
                Payment Status
              </label>
              <select
                aria-label="Edit payment status"
                value={paymentStatus}
                onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
                className="w-full h-9 rounded-lg bg-charcoal-light border border-cream/15 px-2.5 text-xs text-cream focus:outline-none focus:border-gold"
              >
                {PAYMENT_STATUSES.map((ps) => (
                  <option key={ps} value={ps}>
                    {ps}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="text-[11px] font-semibold text-cream-muted block mb-1">
                Discount (₹)
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
                className="w-full h-9 rounded-lg bg-charcoal-light border border-cream/15 px-2.5 text-xs font-mono text-cream focus:outline-none focus:border-gold"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-cream-muted block mb-1">
                Tax (₹)
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={tax}
                onChange={(e) => setTax(e.target.value)}
                className="w-full h-9 rounded-lg bg-charcoal-light border border-cream/15 px-2.5 text-xs font-mono text-cream focus:outline-none focus:border-gold"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-cream-muted block mb-1">
                Delivery (₹)
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                disabled={orderType !== "delivery"}
                value={orderType === "delivery" ? deliveryCharges : "0"}
                onChange={(e) => setDeliveryCharges(e.target.value)}
                className="w-full h-9 rounded-lg bg-charcoal-light border border-cream/15 px-2.5 text-xs font-mono text-cream disabled:opacity-40 focus:outline-none focus:border-gold"
              />
            </div>
          </div>

          <div>
            <label className="text-[11px] font-semibold text-cream-muted block mb-1">
              Special Instructions
            </label>
            <textarea
              rows={2}
              value={specialInstructions}
              onChange={(e) => setSpecialInstructions(e.target.value)}
              placeholder="Kitchen notes, allergies, or delivery instructions..."
              className="w-full rounded-lg bg-charcoal-light border border-cream/15 p-2.5 text-xs text-cream placeholder:text-cream-muted/50 focus:outline-none focus:border-gold resize-none"
            />
          </div>
        </div>

        {/* Totals Footer & Actions */}
        <div className="rounded-xl bg-charcoal p-3.5 border border-gold/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <span className="text-[11px] text-cream-muted block">
              Items Subtotal: ₹{subtotal.toLocaleString("en-IN")}
            </span>
            <span className="text-lg font-extrabold text-gold flex items-center tabular-nums">
              Grand Total: <IndianRupee className="w-4 h-4 ml-1 mr-0.5" />
              {grandTotal.toLocaleString("en-IN")}
            </span>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="h-9 px-3.5 rounded-lg bg-charcoal-light hover:bg-cream/10 border border-cream/15 text-xs font-semibold text-cream inline-flex items-center gap-1.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? "Saving..." : "Save Changes"}
            </button>
          </div>
        </div>
      </form>
    </>
  );
}
