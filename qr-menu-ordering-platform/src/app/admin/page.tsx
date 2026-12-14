"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Flame, LogOut, UtensilsCrossed, Layers, Settings, Loader2, RotateCcw, AlertTriangle, ExternalLink } from "lucide-react";
import { apiFetch, clearAdminToken, getAdminToken } from "@/lib/api";
import { MenuManager } from "@/components/admin/menu-manager";
import CategoryManager from "@/components/admin/category-manager";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { toast } from "sonner";

interface Category {
  id: string;
  name: string;
  emoji: string;
  sortOrder: number;
  _count: { items: number };
}

type TabId = "menu-items" | "categories" | "settings";

const tabs: { id: TabId; label: string; icon: React.ReactNode }[] = [
  { id: "menu-items", label: "Menu Items", icon: <UtensilsCrossed className="w-4 h-4" /> },
  { id: "categories", label: "Categories", icon: <Layers className="w-4 h-4" /> },
  { id: "settings", label: "Settings", icon: <Settings className="w-4 h-4" /> },
];

export default function AdminDashboardPage() {
  const router = useRouter();
  const [authStatus, setAuthStatus] = useState<"loading" | "authenticated" | "unauthenticated">("loading");
  const [activeTab, setActiveTab] = useState<TabId>("menu-items");
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<Record<string, string>>({});

  // Auth guard
  useEffect(() => {
    async function verifyAuth() {
      const token = getAdminToken();
      if (!token) {
        setAuthStatus("unauthenticated");
        router.push("/admin/login");
        return;
      }
      try {
        const res = await apiFetch("/api/admin/me", {}, true);
        if (!res.ok) {
          clearAdminToken();
          setAuthStatus("unauthenticated");
          router.push("/admin/login");
          return;
        }
        setAuthStatus("authenticated");
      } catch {
        setAuthStatus("unauthenticated");
        router.push("/admin/login");
      }
    }
    verifyAuth();
  }, [router]);

  const fetchData = useCallback(async () => {
    try {
      const [catRes, setRes] = await Promise.all([
        apiFetch("/api/admin/categories", {}, true),
        apiFetch("/api/admin/settings", {}, true),
      ]);

      if (catRes.ok) {
        const catData = await catRes.json();
        setCategories(catData);
      }
      if (setRes.ok) {
        const setData = await setRes.json();
        setSettings(setData);
      }
    } catch (err) {
      console.error("Fetch error:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authStatus === "authenticated") fetchData();
  }, [authStatus, fetchData]);

  const handleSettingToggle = async (key: string, checked: boolean) => {
    try {
      const res = await apiFetch(
        "/api/admin/settings",
        {
          method: "PUT",
          body: JSON.stringify({ key, value: String(checked) }),
        },
        true
      );
      if (res.ok) {
        setSettings((prev) => ({ ...prev, [key]: String(checked) }));
        const label = key.replace(/_/g, " ").replace(/enabled/i, "").trim();
        toast.success(checked ? `${label} orders enabled` : `${label} orders disabled`);
      }
    } catch {
      toast.error("Failed to update setting");
    }
  };

  const handleResetCounter = async (key: string) => {
    try {
      const res = await apiFetch(
        "/api/admin/reset-counter",
        {
          method: "POST",
          body: JSON.stringify({ key }),
        },
        true
      );
      if (res.ok) {
        toast.success(`Counter "${key}" reset to 0`);
      }
    } catch {
      toast.error("Failed to reset counter");
    }
  };

  const handleLogout = async () => {
    await apiFetch("/api/admin/logout", { method: "POST" }, true).catch(() => {});
    clearAdminToken();
    router.push("/admin/login");
  };

  if (authStatus !== "authenticated") {
    return (
      <div className="min-h-screen bg-[#1f1a17] flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-[#f4b41a] animate-spin" />
      </div>
    );
  }

  const orderTypeSettings: { key: string; label: string; description: string; icon: React.ReactNode; color: string }[] = [
    {
      key: "dine_in_enabled",
      label: "Dine-in Orders",
      description: "When enabled, customers can place dine-in orders with a table number",
      icon: <UtensilsCrossed className="w-4 h-4" />,
      color: "#f4b41a",
    },
    {
      key: "delivery_enabled",
      label: "Delivery Orders",
      description: "When enabled, customers can place delivery orders with address details",
      icon: <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-truck"><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/></svg>,
      color: "#4c7a4e",
    },
    {
      key: "takeaway_enabled",
      label: "Takeaway Orders",
      description: "When enabled, customers will see a Takeaway option at checkout",
      icon: <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-package"><path d="M16.5 9.4 7.55 4.24"/><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.29 7 12 12 20.71 7"/><line x1="12" x2="12" y1="22" y2="12"/></svg>,
      color: "#c47a3a",
    },
  ];

  return (
    <div className="min-h-screen bg-[#1f1a17] flex flex-col">
      {/* Header */}
      <header className="bg-[#1f1a17] border-b border-[#3d3530] px-4 py-3 flex items-center justify-between sticky top-0 z-30">
        <div className="flex items-center gap-3">
          <div className="flex items-center justify-center w-9 h-9 rounded-xl bg-[#e8402c]/15 border border-[#e8402c]/20">
            <Flame className="w-5 h-5 text-[#e8402c]" />
          </div>
          <div>
            <h1
              className="text-base font-bold text-[#fbf3e7] leading-tight"
              style={{ fontFamily: "var(--font-fraunces), serif" }}
            >
              Admin Dashboard
            </h1>
            <p className="text-[0.65rem] text-[#a89b8c]">Dine Devine</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => window.open("/", "_blank")}
            className="text-[#a89b8c] hover:text-[#f4b41a] hover:bg-[#3d3530] gap-1.5"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span className="hidden sm:inline text-xs">View Site</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={handleLogout}
            className="text-[#a89b8c] hover:text-[#fbf3e7] hover:bg-[#3d3530] gap-2"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden sm:inline">Logout</span>
          </Button>
        </div>
      </header>

      {/* Tabs */}
      <nav className="bg-[#1f1a17] border-b border-[#3d3530]/60 px-4">
        <div className="flex gap-1 overflow-x-auto no-scrollbar py-2">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-[0.8rem] font-semibold transition-all whitespace-nowrap ${
                activeTab === tab.id
                  ? "bg-[#f4b41a] text-[#1f1a17]"
                  : "bg-[#2a2420] text-[#a89b8c] hover:bg-[#3d3530] hover:text-[#fbf3e7]"
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </div>
      </nav>

      {/* Content */}
      <main className="flex-1 px-4 py-5 pb-10">
        {loading ? (
          <div className="space-y-4">
            <Skeleton className="h-8 w-48 bg-[#2a2420]" />
            <Skeleton className="h-32 w-full bg-[#2a2420] rounded-2xl" />
            <Skeleton className="h-32 w-full bg-[#2a2420] rounded-2xl" />
          </div>
        ) : (
          <>
            {activeTab === "menu-items" && (
              <MenuManager
                categories={categories}
                onDataChange={fetchData}
              />
            )}

            {activeTab === "categories" && (
              <CategoryManager
                categories={categories}
                onDataChange={fetchData}
              />
            )}

            {activeTab === "settings" && (
              <div className="space-y-5 max-w-lg">
                {/* Order Type Toggles */}
                <div className="bg-[#2a2420] rounded-2xl p-5 border border-[#3d3530]">
                  <h2
                    className="font-bold text-[0.95rem] mb-1 text-[#fbf3e7] flex items-center gap-2.5"
                    style={{ fontFamily: "var(--font-fraunces), serif" }}
                  >
                    <span className="w-2 h-2 rounded-full bg-[#f4b41a]" />
                    Order Types
                  </h2>
                  <p className="text-xs text-[#a89b8c] mb-4">
                    Toggle which order types are available to customers. At least one type should remain enabled.
                  </p>
                  <div className="flex flex-col gap-4">
                    {orderTypeSettings.map((setting) => {
                      const isEnabled = settings[setting.key] === "true";
                      const isDefault = setting.key === "dine_in_enabled" ? settings[setting.key] === undefined : false;
                      const checked = setting.key === "dine_in_enabled"
                        ? (settings[setting.key] !== undefined ? isEnabled : true)
                        : isEnabled;

                      return (
                        <div
                          key={setting.key}
                          className="flex items-center justify-between gap-4 rounded-xl bg-[#1f1a17] border border-[#3d3530] p-3.5"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className="flex items-center justify-center w-9 h-9 rounded-lg shrink-0"
                              style={{ backgroundColor: `${setting.color}20`, color: setting.color }}
                            >
                              {setting.icon}
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-[#fbf3e7]">
                                {setting.label}
                              </p>
                              <p className="text-[0.7rem] text-[#a89b8c] mt-0.5 leading-relaxed">
                                {setting.description}
                              </p>
                            </div>
                          </div>
                          <Switch
                            checked={checked}
                            onCheckedChange={(c) => handleSettingToggle(setting.key, c)}
                            className="data-[state=checked]:bg-[#f4b41a] shrink-0"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Counter Reset */}
                <div className="bg-[#2a2420] rounded-2xl p-5 border border-[#3d3530]">
                  <h2
                    className="font-bold text-[0.95rem] mb-4 text-[#fbf3e7] flex items-center gap-2.5"
                    style={{ fontFamily: "var(--font-fraunces), serif" }}
                  >
                    <span className="w-2 h-2 rounded-full bg-[#e8402c]" />
                    Order Counter Reset
                  </h2>
                  <p className="text-xs text-[#a89b8c] mb-4">
                    Reset sequential order numbers. Useful at the start of a new day or service.
                  </p>
                  <div className="flex flex-col gap-3">
                    {[
                      { key: "dine_in", label: "Dine-in", prefix: "D" },
                      { key: "delivery", label: "Delivery", prefix: "DLV" },
                      { key: "takeaway", label: "Takeaway", prefix: "TK" },
                    ].map(({ key, label, prefix }) => (
                      <AlertDialog key={key}>
                        <AlertDialogTrigger asChild>
                          <Button
                            variant="outline"
                            className="w-full justify-between bg-[#1f1a17] border-[#3d3530] hover:bg-[#3d3530] hover:border-[#4d4540] text-[#fbf3e7] h-11"
                          >
                            <span className="flex items-center gap-2 text-sm">
                              <RotateCcw className="w-4 h-4 text-[#a89b8c]" />
                              Reset {label} counter
                              <span className="text-[#a89b8c] text-xs">({prefix}-X)</span>
                            </span>
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent className="bg-[#2a2420] border-[#3d3530]">
                          <AlertDialogHeader>
                            <AlertDialogTitle className="text-[#fbf3e7]">
                              Reset {label} order numbers?
                            </AlertDialogTitle>
                            <AlertDialogDescription className="text-[#a89b8c]">
                              This will reset the {label} counter back to 0. The next {label.toLowerCase()} order will be{" "}
                              <span className="text-[#f4b41a] font-semibold">{prefix}-1</span>.
                              This cannot be undone.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel className="bg-[#3d3530] text-[#fbf3e7] border-[#4d4540] hover:bg-[#4d4540]">
                              Cancel
                            </AlertDialogCancel>
                            <AlertDialogAction
                              onClick={() => handleResetCounter(key)}
                              className="bg-[#e8402c] hover:bg-[#d63825] text-white"
                            >
                              Reset
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    ))}
                  </div>
                </div>

                {/* Info */}
                <div className="bg-[#f4b41a]/10 border border-[#f4b41a]/30 rounded-2xl p-4 flex items-start gap-3">
                  <AlertTriangle className="w-4 h-4 text-[#f4b41a] mt-0.5 flex-shrink-0" />
                  <div>
                    <p className="text-xs font-semibold text-[#f4b41a]">Default credentials</p>
                    <p className="text-xs text-[#a89b8c] mt-0.5">
                      Email: admin@chillilounge.com / Password: admin123
                    </p>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}