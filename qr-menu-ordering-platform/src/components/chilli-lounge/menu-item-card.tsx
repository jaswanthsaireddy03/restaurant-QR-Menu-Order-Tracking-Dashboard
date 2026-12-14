"use client";

import { useOrderStore } from "@/lib/store";
import type { MenuItem } from "./menu-view";
import { Minus, Plus } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

const cardVariant = {
  hidden: { opacity: 0, y: 16 },
  show: { opacity: 1, y: 0, transition: { duration: 0.35, ease: "easeOut" as const } },
};

interface MenuItemCardProps {
  item: MenuItem;
  categoryName: string;
}

export function MenuItemCard({ item, categoryName }: MenuItemCardProps) {
  const items = useOrderStore((s) => s.items);
  const addItem = useOrderStore((s) => s.addItem);
  const setQuantity = useOrderStore((s) => s.setQuantity);

  const isSoldOut = item.available === false;
  const cartItem = items.find((i) => i.name === item.name);
  const quantity = cartItem?.quantity || 0;

  return (
    <motion.div
      variants={cardVariant}
      layout
      className={`bg-[#2a2420] rounded-2xl p-4 border transition-colors group ${
        isSoldOut
          ? "border-[#3d3530] opacity-50"
          : "border-[#3d3530] hover:border-[#4d4540]"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        {/* Text content */}
        <div className="flex-1 min-w-0">
          {/* Category tag */}
          <span className="inline-block px-2 py-0.5 rounded-md bg-[#f4b41a]/15 text-[#f4b41a] text-[0.65rem] font-bold uppercase tracking-wider mb-2">
            {categoryName}
          </span>
          <h3
            className="font-bold text-[#fbf3e7] text-[0.95rem] leading-snug"
            style={{ fontFamily: "var(--font-fraunces), serif" }}
          >
            {item.name}
          </h3>
          <p className="text-[0.78rem] text-[#a89b8c] mt-1 leading-relaxed">
            {item.description}
          </p>
          <p className={`text-[1.1rem] font-extrabold mt-2.5 tabular-nums tracking-tight ${isSoldOut ? "text-[#6b6359]" : "text-[#e8402c]"}`}>
            ₹{item.price}
          </p>
        </div>

        {/* Quantity control / Sold Out */}
        <div className="flex-shrink-0 self-center">
          {isSoldOut ? (
            <span className="px-4 py-2.5 bg-[#3d3530] text-[#6b6359] rounded-xl text-[0.72rem] font-extrabold tracking-wider uppercase border border-[#4d4540]">
              Sold Out
            </span>
          ) : (
            <AnimatePresence mode="wait">
              {quantity === 0 ? (
                <motion.button
                  key="add"
                  initial={{ opacity: 0, scale: 0.7 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.7 }}
                  whileTap={{ scale: 0.85 }}
                  whileHover={{ scale: 1.05 }}
                  transition={{ type: "spring", stiffness: 400, damping: 20 }}
                  onClick={() => addItem(item.name, item.price, item.id)}
                  className="px-5 py-2.5 bg-[#f4b41a] text-[#1f1a17] rounded-xl text-[0.78rem] font-extrabold tracking-wider hover:bg-[#f5c03a] shadow-md shadow-[#f4b41a]/20 transition-colors"
                >
                  ADD
                </motion.button>
              ) : (
                <motion.div
                  key="stepper"
                  initial={{ opacity: 0, scale: 0.7 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.7 }}
                  transition={{ type: "spring", stiffness: 400, damping: 20 }}
                  className="flex items-center bg-[#f4b41a] rounded-xl shadow-md shadow-[#f4b41a]/20"
                >
                  <button
                    onClick={() => setQuantity(item.name, quantity - 1)}
                    className="p-2.5 text-[#1f1a17] hover:bg-[#e8a815] rounded-l-xl transition-colors active:scale-90"
                    aria-label="Decrease quantity"
                  >
                    <Minus className="w-4 h-4" strokeWidth={2.5} />
                  </button>
                  <span className="text-[#1f1a17] font-extrabold text-[0.85rem] min-w-[26px] text-center tabular-nums">
                    {quantity}
                  </span>
                  <button
                    onClick={() => setQuantity(item.name, quantity + 1)}
                    className="p-2.5 text-[#1f1a17] hover:bg-[#e8a815] rounded-r-xl transition-colors active:scale-90"
                    aria-label="Increase quantity"
                  >
                    <Plus className="w-4 h-4" strokeWidth={2.5} />
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          )}
        </div>
      </div>
    </motion.div>
  );
}