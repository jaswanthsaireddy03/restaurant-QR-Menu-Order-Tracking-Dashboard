'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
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
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Plus, Pencil, Trash2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';

interface Category {
  id: string;
  name: string;
  emoji: string;
  sortOrder: number;
  _count: { items: number };
}

interface CategoryManagerProps {
  categories: Category[];
  onDataChange: () => void;
}

export default function CategoryManager({ categories, onDataChange }: CategoryManagerProps) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [formName, setFormName] = useState('');
  const [formEmoji, setFormEmoji] = useState('');
  const [formSortOrder, setFormSortOrder] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Category | null>(null);

  const resetForm = () => {
    setFormName('');
    setFormEmoji('');
    setFormSortOrder('');
    setEditingCategory(null);
  };

  const openCreateDialog = () => {
    resetForm();
    setDialogOpen(true);
  };

  const openEditDialog = (category: Category) => {
    setEditingCategory(category);
    setFormName(category.name);
    setFormEmoji(category.emoji);
    setFormSortOrder(String(category.sortOrder));
    setDialogOpen(true);
  };

  const handleSubmit = async () => {
    if (!formName.trim() || !formEmoji.trim()) return;

    setSubmitting(true);
    try {
      const body: { name: string; emoji: string; sortOrder?: number } = {
        name: formName.trim(),
        emoji: formEmoji.trim(),
      };

      const sortOrderVal = formSortOrder.trim();
      if (sortOrderVal !== '') {
        body.sortOrder = parseInt(sortOrderVal, 10);
      }

      if (editingCategory) {
        const res = await apiFetch(
          `/api/admin/categories/${editingCategory.id}`,
          {
            method: 'PUT',
            body: JSON.stringify(body),
          },
          true
        );
        if (!res.ok) throw new Error('Failed to update category');
      } else {
        const res = await apiFetch(
          '/api/admin/categories',
          {
            method: 'POST',
            body: JSON.stringify(body),
          },
          true
        );
        if (!res.ok) throw new Error('Failed to create category');
      }

      toast.success(editingCategory ? `Category "${editingCategory.name}" updated` : `Category "${formName.trim()}" created`);
      setDialogOpen(false);
      resetForm();
      onDataChange();
    } catch {
      toast.error(editingCategory ? 'Failed to update category' : 'Failed to create category');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;

    setDeleting(true);
    try {
      const res = await apiFetch(
        `/api/admin/categories/${deleteTarget.id}`,
        { method: 'DELETE' },
        true
      );
      if (!res.ok) throw new Error('Failed to delete category');

      toast.success(`Deleted "${deleteTarget.name}" and its items`);
      setDeleteTarget(null);
      onDataChange();
    } catch {
      toast.error('Failed to delete category');
    } finally {
      setDeleting(false);
    }
  };

  const sortedCategories = [...categories].sort((a, b) => a.sortOrder - b.sortOrder);

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <h2
          className="text-xl font-semibold text-[#fbf3e7]"
          style={{ fontFamily: 'var(--font-fraunces), serif' }}
        >
          Categories
        </h2>
        <Button
          onClick={openCreateDialog}
          className="bg-[#f4b41a] text-[#1f1a17] hover:bg-[#d9a015] font-medium rounded-xl"
        >
          <Plus className="h-4 w-4 mr-1.5" />
          Add Category
        </Button>
      </div>

      {sortedCategories.length === 0 && (
        <div className="text-center py-12 text-[#a89b8c]">
          <p className="text-sm">No categories yet. Add one to get started.</p>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {sortedCategories.map((category) => (
          <div
            key={category.id}
            className="bg-[#2a2420] border border-[#3d3530] rounded-2xl p-4 flex items-start gap-3 transition-colors hover:border-[#a89b8c]/40"
          >
            <span className="text-4xl leading-none shrink-0 mt-0.5">{category.emoji}</span>

            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <h3
                  className="font-semibold text-[#fbf3e7] truncate"
                  style={{ fontFamily: 'var(--font-fraunces), serif' }}
                >
                  {category.name}
                </h3>
                <Badge
                  variant="secondary"
                  className="bg-[#3d3530] text-[#a89b8c] hover:bg-[#3d3530] shrink-0 text-xs"
                >
                  {category._count.items} {category._count.items === 1 ? 'item' : 'items'}
                </Badge>
              </div>
              <p className="text-xs text-[#a89b8c]">Sort order: {category.sortOrder}</p>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <Button
                variant="ghost"
                size="icon"
                onClick={() => openEditDialog(category)}
                className="h-8 w-8 text-[#a89b8c] hover:text-[#f4b41a] hover:bg-[#3d3530]"
                aria-label={`Edit ${category.name}`}
              >
                <Pencil className="h-4 w-4" />
              </Button>

              <AlertDialog
                open={deleteTarget?.id === category.id}
                onOpenChange={(open) => {
                  if (!open) setDeleteTarget(null);
                  else setDeleteTarget(category);
                }}
              >
                <AlertDialogTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-[#a89b8c] hover:text-[#e8402c] hover:bg-[#3d3530]"
                    aria-label={`Delete ${category.name}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent className="bg-[#2a2420] border-[#3d3530]">
                  <AlertDialogHeader>
                    <AlertDialogTitle className="text-[#fbf3e7]">
                      Delete &ldquo;{category.name}&rdquo;?
                    </AlertDialogTitle>
                    <AlertDialogDescription className="text-[#a89b8c]">
                      Deleting this category will also delete all {category._count.items}{' '}
                      {category._count.items === 1 ? 'item' : 'items'} in it. This cannot be undone.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel
                      className="bg-[#3d3530] text-[#fbf3e7] hover:bg-[#4d4540] border-0"
                      onClick={() => setDeleteTarget(null)}
                    >
                      Cancel
                    </AlertDialogCancel>
                    <AlertDialogAction
                      onClick={handleDelete}
                      disabled={deleting}
                      className="bg-[#e8402c] text-[#fbf3e7] hover:bg-[#c7351f] border-0"
                    >
                      {deleting && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
                      Delete
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </div>
        ))}
      </div>

      {/* Create / Edit Dialog */}
      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!open) {
            setDialogOpen(false);
            resetForm();
          }
        }}
      >
        <DialogContent className="bg-[#2a2420] border-[#3d3530] sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[#fbf3e7]" style={{ fontFamily: 'var(--font-fraunces), serif' }}>
              {editingCategory ? 'Edit Category' : 'Add Category'}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="cat-name" className="text-[#a89b8c]">
                Name
              </Label>
              <Input
                id="cat-name"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="e.g. Appetizers"
                className="bg-[#1f1a17] border-[#3d3530] text-[#fbf3e7] placeholder:text-[#a89b8c]/50 focus:border-[#f4b41a]"
                autoFocus
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="cat-emoji" className="text-[#a89b8c]">
                Emoji
              </Label>
              <Input
                id="cat-emoji"
                value={formEmoji}
                onChange={(e) => setFormEmoji(e.target.value)}
                placeholder="e.g. 🍗"
                className="bg-[#1f1a17] border-[#3d3530] text-[#fbf3e7] placeholder:text-[#a89b8c]/50 focus:border-[#f4b41a]"
              />
              <p className="text-xs text-[#a89b8c]/60">Enter a single emoji to represent this category.</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="cat-sort" className="text-[#a89b8c]">
                Sort Order
                <span className="text-[#a89b8c]/50 ml-1 font-normal">(optional)</span>
              </Label>
              <Input
                id="cat-sort"
                type="number"
                value={formSortOrder}
                onChange={(e) => setFormSortOrder(e.target.value)}
                placeholder="Auto-assigned if blank"
                className="bg-[#1f1a17] border-[#3d3530] text-[#fbf3e7] placeholder:text-[#a89b8c]/50 focus:border-[#f4b41a]"
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setDialogOpen(false);
                resetForm();
              }}
              className="border-[#3d3530] text-[#a89b8c] hover:bg-[#3d3530] hover:text-[#fbf3e7]"
            >
              Cancel
            </Button>
            <Button
              onClick={handleSubmit}
              disabled={submitting || !formName.trim() || !formEmoji.trim()}
              className="bg-[#f4b41a] text-[#1f1a17] hover:bg-[#d9a015] disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
              {editingCategory ? 'Save Changes' : 'Create Category'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
