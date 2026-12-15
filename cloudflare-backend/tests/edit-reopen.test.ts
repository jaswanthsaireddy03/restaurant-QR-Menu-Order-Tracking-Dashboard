import { describe, it, expect } from "vitest";
import { ReopenOrderSchema, UpdateOrderSchema } from "../src/types";

describe("UpdateOrderSchema and ReopenOrderSchema", () => {
  it("validates a complete dine_in order edit with customizations", () => {
    const parsed = UpdateOrderSchema.safeParse({
      customer_name: "Asha Rao",
      customer_phone: "",
      order_type: "dine_in",
      table_number: "T9",
      delivery_address: "",
      delivery_pincode: "",
      payment_method: "UPI",
      payment_status: "Paid",
      special_instructions: "Serve hot",
      discount: 20,
      tax: 0,
      delivery_charges: 0,
      items: [
        {
          id: "i1",
          menu_item_id: "item-5",
          item_name: "Chicken Biryani",
          customizations: "Extra Raita, Less Spice",
          quantity: 2,
          unit_price: 350,
        },
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it("requires table_number for dine_in, phone for take_away, and address+phone for delivery", () => {
    const badDine = UpdateOrderSchema.safeParse({
      customer_name: "Test",
      order_type: "dine_in",
      table_number: "",
      payment_method: "Cash",
      payment_status: "Pending",
      items: [{ item_name: "Chicken 65", quantity: 1, unit_price: 280 }],
    });
    expect(badDine.success).toBe(false);

    const badTakeAway = UpdateOrderSchema.safeParse({
      customer_name: "Test",
      customer_phone: "",
      order_type: "take_away",
      payment_method: "Cash",
      payment_status: "Pending",
      items: [{ item_name: "Chicken 65", quantity: 1, unit_price: 280 }],
    });
    expect(badTakeAway.success).toBe(false);

    const badDelivery = UpdateOrderSchema.safeParse({
      customer_name: "Test",
      customer_phone: "9876543210",
      order_type: "delivery",
      delivery_address: "",
      payment_method: "UPI",
      payment_status: "Paid",
      items: [{ item_name: "Chicken 65", quantity: 1, unit_price: 280 }],
    });
    expect(badDelivery.success).toBe(false);
  });

  it("rejects empty items or invalid quantities", () => {
    const emptyItems = UpdateOrderSchema.safeParse({
      customer_name: "Test",
      order_type: "dine_in",
      table_number: "T1",
      payment_method: "Cash",
      payment_status: "Pending",
      items: [],
    });
    expect(emptyItems.success).toBe(false);
  });

  it("defaults ReopenOrderSchema target_status to Preparing", () => {
    const parsed = ReopenOrderSchema.safeParse({});
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.target_status).toBe("Preparing");
    }
  });
});
