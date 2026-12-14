"use client";

import { useRef, useState, useEffect, useMemo } from "react";
import { MenuItemCard } from "./menu-item-card";
import { Flame, Search, X } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { apiFetch } from "@/lib/api";

export interface MenuItem {
  id?: string;
  name: string;
  description: string;
  price: number;
  available?: boolean;
}

export interface MenuCategory {
  id: string;
  name: string;
  emoji: string;
  items: MenuItem[];
}

const staggerContainer = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: {
      staggerChildren: 0.05,
      delayChildren: 0.1,
    },
  },
};

export function MenuView() {
  const [menuCategories, setMenuCategories] = useState<MenuCategory[]>([]);
  const [activeCategory, setActiveCategory] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const categoryRefs = useRef<Record<string, HTMLElement | null>>({});
  const isScrolling = useRef(false);

  // Fetch menu from API
  useEffect(() => {
    async function fetchMenu() {
      try {
        const res = await apiFetch("/api/menu");
        if (res.ok) {
          const data: MenuCategory[] = await res.json();
          setMenuCategories(data);
          if (data.length > 0 && !activeCategory) {
            setActiveCategory(data[0].id);
          }
        }
      } catch (err) {
        console.error("Failed to fetch menu:", err);
      } finally {
        setLoading(false);
      }
    }
    fetchMenu();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Filter categories and items by search
  const filteredCategories = useMemo(() => {
    if (!searchQuery.trim()) return menuCategories;
    const q = searchQuery.toLowerCase();
    return menuCategories
      .map((cat) => ({
        ...cat,
        items: cat.items.filter(
          (item) =>
            item.name.toLowerCase().includes(q) ||
            item.description?.toLowerCase().includes(q)
        ),
      }))
      .filter((cat) => cat.items.length > 0);
  }, [menuCategories, searchQuery]);

  // Intersection observer to track which category is visible
  useEffect(() => {
    if (filteredCategories.length === 0) return;
    const observers: IntersectionObserver[] = [];

    filteredCategories.forEach((cat) => {
      const el = categoryRefs.current[cat.id];
      if (!el) return;

      const observer = new IntersectionObserver(
        ([entry]) => {
          if (entry.isIntersecting && entry.intersectionRatio > 0.25 && !isScrolling.current) {
            setActiveCategory(cat.id);
          }
        },
        { threshold: 0.25 }
      );
      observer.observe(el);
      observers.push(observer);
    });

    return () => observers.forEach((o) => o.disconnect());
  }, [filteredCategories]);

  const scrollToCategory = (id: string) => {
    setActiveCategory(id);
    isScrolling.current = true;
    categoryRefs.current[id]?.scrollIntoView({ behavior: "smooth", block: "start" });
    setTimeout(() => {
      isScrolling.current = false;
    }, 600);
  };

  // Loading skeleton
  if (loading) {
    return (
      <div className="flex flex-col">
        <header className="relative overflow-hidden bg-gradient-to-br from-[#1f1a17] via-[#6b1e23] to-[#1f1a17] text-[#fbf3e7] px-5 pt-12 pb-7">
          <div className="absolute top-[-40%] right-[-20%] w-72 h-72 rounded-full bg-[#e8402c]/10 blur-3xl" />
          <div className="absolute bottom-[-30%] left-[-15%] w-60 h-60 rounded-full bg-[#f4b41a]/[0.08] blur-3xl" />
          <div className="relative flex items-center gap-4">
            <div className="flex items-center justify-center w-14 h-14 rounded-2xl bg-[#e8402c]/15 border border-[#e8402c]/20">
              <Flame className="w-8 h-8 text-[#e8402c]" />
            </div>
            <div>
              <div className="h-7 w-48 bg-[#3d3530] rounded-lg animate-pulse" />
              <div className="h-4 w-72 bg-[#3d3530]/60 rounded mt-2 animate-pulse" />
            </div>
          </div>
        </header>
        <div className="flex gap-2.5 px-4 py-3 overflow-hidden">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-9 w-24 bg-[#2a2420] rounded-full animate-pulse" />
          ))}
        </div>
        <div className="px-4 py-7 space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-24 bg-[#2a2420] rounded-2xl animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      {/* ── Full-Bleed Hero ───────────────────────────── */}
      <header className="relative overflow-hidden bg-gradient-to-br from-[#1f1a17] via-[#6b1e23] to-[#1f1a17] text-[#fbf3e7] px-5 pt-12 pb-7">
        {/* Decorative glow orbs */}
        <div className="absolute top-[-40%] right-[-20%] w-72 h-72 rounded-full bg-[#e8402c]/10 blur-3xl pointer-events-none" />
        <div className="absolute bottom-[-30%] left-[-15%] w-60 h-60 rounded-full bg-[#f4b41a]/[0.08] blur-3xl pointer-events-none" />

        <div className="relative flex items-center gap-4">
          <div className="flex items-center justify-center w-14 h-14 rounded-2xl bg-[#e8402c]/15 border border-[#e8402c]/20 shrink-0">
            <Flame className="w-8 h-8 text-[#e8402c]" />
          </div>
          <div className="min-w-0">
            <h1
              className="text-[1.75rem] font-extrabold tracking-tight leading-tight truncate"
              style={{ fontFamily: "var(--font-fraunces), serif" }}
            >
              Dine Devine
            </h1>
            <p className="text-[0.75rem] text-[#fbf3e7]/50 mt-1 tracking-widest uppercase font-medium truncate">
              Fine dining &middot; Chicken, biryani &amp; seafood specialists
            </p>
          </div>
        </div>
      </header>

      {/* ── Search Bar ──────────────────────────────── */}
      <div className="px-4 pt-3 pb-1 bg-[#1f1a17]">
        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#a89b8c]" />
          <input
            type="text"
            placeholder="Search dishes, biryani, chicken..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full h-10 pl-10 pr-10 bg-[#2a2420] border border-[#3d3530] rounded-xl text-sm text-[#fbf3e7] placeholder:text-[#a89b8c]/50 focus:outline-none focus:border-[#f4b41a] focus:ring-1 focus:ring-[#f4b41a]/20 transition-colors"
          />
          <AnimatePresence>
            {searchQuery && (
              <motion.button
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.8 }}
                onClick={() => setSearchQuery("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-full bg-[#3d3530] text-[#a89b8c] hover:text-[#fbf3e7] hover:bg-[#4d4540] transition-colors"
              >
                <X className="w-3 h-3" />
              </motion.button>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* ── Sticky Category Navigation ────────────────── */}
      <nav className="sticky top-0 z-30 bg-[#1f1a17]/95 backdrop-blur-md border-b border-[#3d3530]/60">
        <div className="flex overflow-x-auto no-scrollbar px-4 gap-2.5 py-3">
          {filteredCategories.map((cat) => (
            <button
              key={cat.id}
              onClick={() => scrollToCategory(cat.id)}
              className={`flex-shrink-0 px-4 py-2 rounded-full text-[0.78rem] font-semibold transition-all duration-200 ${
                activeCategory === cat.id
                  ? "bg-[#f4b41a] text-[#1f1a17] shadow-lg shadow-[#f4b41a]/25"
                  : "bg-[#3d3530] text-[#a89b8c] hover:bg-[#4d4540] hover:text-[#fbf3e7] active:scale-95"
              }`}
            >
              <span className="mr-1.5">{cat.emoji}</span>
              {cat.name}
            </button>
          ))}
        </div>
      </nav>

      {/* ── Menu Content ──────────────────────────────── */}
      <main className="flex-1 px-4 pb-36">
        {filteredCategories.length === 0 && searchQuery.trim() ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="w-16 h-16 rounded-full bg-[#2a2420] flex items-center justify-center mb-4">
              <Search className="w-7 h-7 text-[#a89b8c]" />
            </div>
            <p className="text-[#fbf3e7] font-semibold mb-1">No results found</p>
            <p className="text-[#a89b8c] text-sm">
              No dishes match &ldquo;{searchQuery}&rdquo;. Try a different search.
            </p>
          </div>
        ) : (
          filteredCategories.map((cat) => (
            <section
              key={cat.id}
              id={`category-${cat.id}`}
              ref={(el) => {
                categoryRefs.current[cat.id] = el;
              }}
              className="pt-7 scroll-mt-14"
            >
              <h2
                className="text-[1.15rem] font-bold text-[#fbf3e7] mb-4 flex items-center gap-2.5"
                style={{ fontFamily: "var(--font-fraunces), serif" }}
              >
                <span className="text-lg">{cat.emoji}</span>
                <span className="relative">
                  {cat.name}
                  <span className="absolute -bottom-1 left-0 w-full h-0.5 bg-gradient-to-r from-[#f4b41a] to-transparent rounded-full" />
                </span>
              </h2>
              <motion.div
                variants={staggerContainer}
                initial="hidden"
                whileInView="show"
                viewport={{ once: true, margin: "-50px" }}
                className="flex flex-col gap-3"
              >
                {cat.items.map((item) => (
                  <MenuItemCard
                    key={item.id || item.name}
                    item={item}
                    categoryName={cat.name}
                  />
                ))}
              </motion.div>
            </section>
          ))
        )}
      </main>
    </div>
  );
}