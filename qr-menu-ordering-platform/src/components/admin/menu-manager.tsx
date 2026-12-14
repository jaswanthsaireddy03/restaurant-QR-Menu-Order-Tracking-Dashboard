"use client";

import { useEffect, useState, useCallback } from "react";
import { Plus, Pencil, Trash2, Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface Category {
  id: string;
  name: string;
  emoji: string;
  _count: { items: number };
}

interface CategorySimple {
  id: string;
  name: string;
  emoji: string;
}

interface MenuItem {
  id: string;
  name: string;
  description: string;
  price: number;
  available: boolean;
  sortOrder: number;
  categoryId: string;
  category: CategorySimple;
}

interface MenuManagerProps {
  categories: Category[];
  onDataChange: () => void;
}

interface ItemFormData {
  name: string;
  description: string;
  price: string;
  categoryId: string;
  available: boolean;
}

const emptyForm: ItemFormData = {
  name: "",
  description: "",
  price: "",
  categoryId: "",
  available: true,
};

export function MenuManager({ categories, onDataChange }: MenuManagerProps) {
  const [items, setItems] = useState<MenuItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);
  const [form, setForm] = useState<ItemFormData>(emptyForm);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  const fetchItems = useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiFetch("/api/admin/menu-items", {}, true);
      if (res.ok) {
        const data = await res.json();
        setItems(data);
      }
    } catch {
      // Silently handle fetch errors
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchItems();
  }, [fetchItems]);

  // Filter items by search
  const filteredItems = searchQuery.trim()
    ? items.filter(
        (item) =>
          item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
          item.description?.toLowerCase().includes(searchQuery.toLowerCase())
      )
    : items;

  // Group items by category, preserving order from categories prop
  const groupedItems = categories
    .map((cat) => ({
      ...cat,
      items: filteredItems
        .filter((item) => item.categoryId === cat.id)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    }))
    .filter((group) => group.items.length > 0);

  const openCreateDialog = () => {
    setEditingItem(null);
    setForm(emptyForm);
    setDialogOpen(true);
  };

  const openEditDialog = (item: MenuItem) => {
    setEditingItem(item);
    setForm({
      name: item.name,
      description: item.description,
      price: String(item.price),
      categoryId: item.categoryId,
      available: item.available,
    });
    setDialogOpen(true);
  };

  const handleSubmit = async () => {
    if (!form.name.trim() || !form.price || !form.categoryId) return;

    setSubmitting(true);
    try {
      const body = {
        name: form.name.trim(),
        description: form.description.trim(),
        price: parseFloat(form.price),
        categoryId: form.categoryId,
        available: form.available,
      };

      const url = editingItem
        ? `/api/admin/menu-items/${editingItem.id}`
        : "/api/admin/menu-items";
      const method = editingItem ? "PUT" : "POST";

      const res = await apiFetch(
        url,
        {
          method,
          body: JSON.stringify(body),
        },
        true
      );

      if (res.ok) {
        toast.success(editingItem ? `"${form.name.trim()}" updated` : `"${form.name.trim()}" added to menu`);
        setDialogOpen(false);
        setEditingItem(null);
        setForm(emptyForm);
        await fetchItems();
        onDataChange();
      }
    } catch {
      toast.error(editingItem ? 'Failed to update item' : 'Failed to add item');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      const res = await apiFetch(
        `/api/admin/menu-items/${id}`,
        { method: "DELETE" },
        true
      );
      if (res.ok) {
        toast.success(`"${items.find(i => i.id === id)?.name}" deleted`);
        await fetchItems();
        onDataChange();
      } else {
        toast.error('Failed to delete item');
      }
    } catch {
      toast.error('Failed to delete item');
    } finally {
      setDeletingId(null);
    }
  };

  const handleToggleAvailable = async (item: MenuItem) => {
    setTogglingId(item.id);
    try {
      const res = await apiFetch(
        `/api/admin/menu-items/${item.id}`,
        {
          method: "PUT",
          body: JSON.stringify({ available: !item.available }),
        },
        true
      );
      if (res.ok) {
        setItems((prev) =>
          prev.map((i) =>
            i.id === item.id ? { ...i, available: !i.available } : i
          )
        );
        onDataChange();
      } else {
        toast.error('Failed to update availability');
      }
    } catch {
      toast.error('Failed to update availability');
    } finally {
      setTogglingId(null);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        {/* Add button skeleton */}
        <div className="flex justify-end">
          <Skeleton className="h-10 w-32 rounded-xl bg-[#3d3530]" />
        </div>
        {/* Category skeletons */}
        {Array.from({ length: 3 }).map((_, ci) => (
          <div key={ci} className="space-y-3">
            <Skeleton className="h-7 w-48 rounded-lg bg-[#3d3530]" />
            {Array.from({ length: 2 }).map((_, ii) => (
              <Skeleton
                key={ii}
                className="h-24 w-full rounded-2xl bg-[#2a2420] border border-[#3d3530]"
              />
            ))}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header with Add Item button */}
      <div className="flex items-center justify-between">
        <p className="text-sm text-[#a89b8c]">
          {filteredItems.length} item{filteredItems.length !== 1 ? "s" : ""} across{" "}
          {groupedItems.length} categor{groupedItems.length !== 1 ? "ies" : "y"}
        </p>
        <Button
          onClick={openCreateDialog}
          className="bg-[#f4b41a] hover:bg-[#d9a216] text-[#1f1a17] font-semibold rounded-xl h-10 px-4 gap-2 transition-colors"
        >
          <Plus className="size-4" />
          <span className="hidden sm:inline">Add Item</span>
          <span className="sm:hidden">Add</span>
        </Button>
      </div>

      {/* Search bar */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#a89b8c]" />
        <Input
          placeholder="Search menu items..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="pl-9 bg-[#2a2420] border-[#3d3530] text-[#fbf3e7] placeholder:text-[#a89b8c]/50 rounded-xl h-10 focus-visible:border-[#f4b41a] focus-visible:ring-[#f4b41a]/20"
        />
        {searchQuery && (
          <button
            onClick={() => setSearchQuery("")}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[#a89b8c] hover:text-[#fbf3e7]"
          >
            Clear
          </button>
        )}
      </div>

      {/* Empty state */}
      {items.length === 0 && !searchQuery && (
        <div className="text-center py-16">
          <p className="text-[#a89b8c] text-lg mb-2">No menu items yet</p>
          <p className="text-[#a89b8c]/60 text-sm">
            Click &quot;Add Item&quot; to create your first menu item.
          </p>
        </div>
      )}

      {items.length > 0 && filteredItems.length === 0 && (
        <div className="text-center py-16">
          <p className="text-[#a89b8c] text-lg mb-2">No results found</p>
          <p className="text-[#a89b8c]/60 text-sm">
            No items match &quot;{searchQuery}&quot;. Try a different search.
          </p>
        </div>
      )}

      {/* Grouped by category */}
      <div className="space-y-8">
        {groupedItems.map((group) => (
          <section key={group.id}>
            {/* Category header */}
            <div className="flex items-center gap-2.5 mb-4">
              <span className="text-lg">{group.emoji}</span>
              <h3
                className="text-[1.05rem] font-bold text-[#fbf3e7]"
                style={{ fontFamily: "var(--font-fraunces), serif" }}
              >
                {group.name}
              </h3>
              <Badge
                variant="secondary"
                className="bg-[#3d3530] text-[#a89b8c] border-0 text-xs font-medium px-2 py-0.5 rounded-full"
              >
                {group.items.length}
              </Badge>
            </div>

            {/* Item cards */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {group.items.map((item) => (
                <div
                  key={item.id}
                  className="bg-[#2a2420] border border-[#3d3530] rounded-2xl p-4 flex flex-col gap-3 transition-colors hover:border-[#4d4540]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="font-semibold text-[#fbf3e7] text-[0.95rem] leading-tight">
                          {item.name}
                        </h4>
                        <Badge className="bg-[#f4b41a]/15 text-[#f4b41a] border-[#f4b41a]/20 text-[0.68rem] font-medium px-2 py-0 rounded-full shrink-0">
                          {item.category.emoji} {item.category.name}
                        </Badge>
                      </div>
                      {item.description && (
                        <p className="text-[#a89b8c] text-sm mt-1 truncate">
                          {item.description}
                        </p>
                      )}
                    </div>
                    <span className="text-[#f4b41a] font-bold text-lg shrink-0 tabular-nums">
                      ₹{item.price}
                    </span>
                  </div>

                  <div className="flex items-center justify-between pt-1 border-t border-[#3d3530]/60">
                    {/* Available toggle */}
                    <label className="flex items-center gap-2 cursor-pointer">
                      <Switch
                        checked={item.available}
                        disabled={togglingId === item.id}
                        onCheckedChange={() => handleToggleAvailable(item)}
                        className="data-[state=checked]:bg-[#f4b41a] data-[state=unchecked]:bg-[#3d3530] border-0"
                      />
                      <span
                        className={`text-xs font-medium transition-colors ${
                          item.available
                            ? togglingId === item.id
                              ? "text-[#a89b8c]"
                              : "text-[#4c7a4e]"
                            : "text-[#a89b8c]"
                        }`}
                      >
                        {togglingId === item.id
                          ? "Updating…"
                          : item.available
                            ? "Available"
                            : "Unavailable"}
                      </span>
                    </label>

                    {/* Action buttons */}
                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openEditDialog(item)}
                        className="h-8 w-8 p-0 text-[#a89b8c] hover:text-[#fbf3e7] hover:bg-[#3d3530] rounded-lg"
                      >
                        <Pencil className="size-3.5" />
                        <span className="sr-only">Edit {item.name}</span>
                      </Button>

                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={deletingId === item.id}
                            className="h-8 w-8 p-0 text-[#a89b8c] hover:text-[#e8402c] hover:bg-[#e8402c]/10 rounded-lg"
                          >
                            {deletingId === item.id ? (
                              <Loader2 className="size-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="size-3.5" />
                            )}
                            <span className="sr-only">Delete {item.name}</span>
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent className="bg-[#2a2420] border-[#3d3530] rounded-2xl">
                          <AlertDialogHeader>
                            <AlertDialogTitle className="text-[#fbf3e7]">
                              Delete &quot;{item.name}&quot;?
                            </AlertDialogTitle>
                            <AlertDialogDescription className="text-[#a89b8c]">
                              This action cannot be undone. This menu item will be
                              permanently removed from your menu.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel className="bg-[#3d3530] border-[#4d4540] text-[#a89b8c] hover:text-[#fbf3e7] hover:bg-[#4d4540] rounded-xl">
                              Cancel
                            </AlertDialogCancel>
                            <AlertDialogAction
                              onClick={() => handleDelete(item.id)}
                              className="bg-[#e8402c] hover:bg-[#c9351f] text-white rounded-xl"
                            >
                              Delete
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>

      {/* Create / Edit Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="bg-[#2a2420] border-[#3d3530] rounded-2xl p-6 sm:max-w-lg w-[calc(100%-2rem)] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle
              className="text-[#fbf3e7] text-xl"
              style={{ fontFamily: "var(--font-fraunces), serif" }}
            >
              {editingItem ? "Edit Menu Item" : "Add Menu Item"}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Name */}
            <div className="space-y-2">
              <Label
                htmlFor="item-name"
                className="text-[#a89b8c] text-sm font-medium"
              >
                Name
              </Label>
              <Input
                id="item-name"
                placeholder="e.g. Chicken Biryani"
                value={form.name}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, name: e.target.value }))
                }
                className="bg-[#1f1a17] border-[#3d3530] text-[#fbf3e7] placeholder:text-[#a89b8c]/50 rounded-xl focus-visible:border-[#f4b41a] focus-visible:ring-[#f4b41a]/20 h-10"
              />
            </div>

            {/* Description */}
            <div className="space-y-2">
              <Label
                htmlFor="item-desc"
                className="text-[#a89b8c] text-sm font-medium"
              >
                Description
              </Label>
              <Textarea
                id="item-desc"
                placeholder="A brief description of the dish…"
                value={form.description}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, description: e.target.value }))
                }
                rows={3}
                className="bg-[#1f1a17] border-[#3d3530] text-[#fbf3e7] placeholder:text-[#a89b8c]/50 rounded-xl focus-visible:border-[#f4b41a] focus-visible:ring-[#f4b41a]/20 resize-none"
              />
            </div>

            {/* Price + Category on same row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label
                  htmlFor="item-price"
                  className="text-[#a89b8c] text-sm font-medium"
                >
                  Price (₹)
                </Label>
                <Input
                  id="item-price"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="0.00"
                  value={form.price}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, price: e.target.value }))
                  }
                  className="bg-[#1f1a17] border-[#3d3530] text-[#fbf3e7] placeholder:text-[#a89b8c]/50 rounded-xl focus-visible:border-[#f4b41a] focus-visible:ring-[#f4b41a]/20 h-10"
                />
              </div>

              <div className="space-y-2">
                <Label className="text-[#a89b8c] text-sm font-medium">
                  Category
                </Label>
                <Select
                  value={form.categoryId}
                  onValueChange={(value) =>
                    setForm((prev) => ({ ...prev, categoryId: value }))
                  }
                >
                  <SelectTrigger className="w-full bg-[#1f1a17] border-[#3d3530] text-[#fbf3e7] rounded-xl h-10 focus:ring-[#f4b41a]/20 focus:border-[#f4b41a] [&_svg]:text-[#a89b8c]">
                    <SelectValue placeholder="Select category" />
                  </SelectTrigger>
                  <SelectContent className="bg-[#2a2420] border-[#3d3530] rounded-xl">
                    {categories.map((cat) => (
                      <SelectItem
                        key={cat.id}
                        value={cat.id}
                        className="text-[#fbf3e7] focus:bg-[#3d3530] focus:text-[#fbf3e7] rounded-lg"
                      >
                        {cat.emoji} {cat.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Available toggle */}
            <div className="flex items-center justify-between rounded-xl bg-[#1f1a17] border border-[#3d3530] p-3">
              <Label
                htmlFor="item-available"
                className="text-[#a89b8c] text-sm font-medium cursor-pointer"
              >
                Available
              </Label>
              <Switch
                id="item-available"
                checked={form.available}
                onCheckedChange={(checked) =>
                  setForm((prev) => ({ ...prev, available: checked }))
                }
                className="data-[state=checked]:bg-[#f4b41a] data-[state=unchecked]:bg-[#3d3530] border-0"
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-2 pt-2">
            <Button
              variant="outline"
              onClick={() => setDialogOpen(false)}
              disabled={submitting}
              className="bg-[#3d3530] border-[#4d4540] text-[#a89b8c] hover:text-[#fbf3e7] hover:bg-[#4d4540] rounded-xl"
            >
              Cancel
            </Button>
            <Button
              onClick={handleSubmit}
              disabled={
                submitting ||
                !form.name.trim() ||
                !form.price ||
                !form.categoryId
              }
              className="bg-[#f4b41a] hover:bg-[#d9a216] text-[#1f1a17] font-semibold rounded-xl gap-2"
            >
              {submitting && <Loader2 className="size-4 animate-spin" />}
              {editingItem ? "Save Changes" : "Add Item"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}