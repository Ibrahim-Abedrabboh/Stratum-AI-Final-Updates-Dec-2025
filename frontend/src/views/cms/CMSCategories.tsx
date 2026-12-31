/**
 * CMS Categories Management
 * Create, edit, reorder, and delete blog categories
 */

import { useState } from 'react';
import {
  PlusIcon,
  TagIcon,
  PencilSquareIcon,
  TrashIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import {
  CMSCategory,
  CategoryCreate,
  CategoryUpdate,
  useAdminCategories,
  useCreateCategory,
  useUpdateCategory,
  useDeleteCategory,
} from '@/api/cms';
import { UnsavedTextNotice } from '@/components/cms/UnsavedTextNotice';
import { useUnsavedText } from '@/hooks/useUnsavedText';
import { tx } from '@/i18n/tx';

const COLOR_PRESETS = [
  '#8B5CF6', '#6366F1', '#3B82F6', '#06B6D4',
  '#10B981', '#F59E0B', '#EF4444', '#EC4899',
  '#6B7280', '#14B8A6',
];

export default function CMSCategories() {
  const { data, isLoading } = useAdminCategories();
  const createMutation = useCreateCategory();
  const updateMutation = useUpdateCategory();
  const deleteMutation = useDeleteCategory();

  const [showEditor, setShowEditor] = useState(false);
  const [editingCategory, setEditingCategory] = useState<CMSCategory | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [formData, setFormData] = useState<CategoryCreate>({
    name: '',
    slug: '',
    description: '',
    color: '#8B5CF6',
    display_order: 0,
    is_active: true,
  });

  const unsaved = useUnsavedText(
    showEditor ? `category:${editingCategory?.id ?? 'new'}` : null,
    formData,
    setFormData
  );

  const categories = data?.categories || [];

  const openEditor = (cat?: CMSCategory) => {
    if (cat) {
      setEditingCategory(cat);
      setFormData({
        name: cat.name,
        slug: cat.slug,
        description: cat.description || '',
        color: cat.color || '#8B5CF6',
        icon: cat.icon || '',
        display_order: cat.display_order,
        is_active: cat.is_active,
      });
    } else {
      setEditingCategory(null);
      setFormData({
        name: '',
        slug: '',
        description: '',
        color: '#8B5CF6',
        display_order: categories.length,
        is_active: true,
      });
    }
    setShowEditor(true);
  };

  const handleSave = () => {
    if (editingCategory) {
      updateMutation.mutate(
        { id: editingCategory.id, data: formData as CategoryUpdate },
        { onSuccess: () => setShowEditor(false) }
      );
    } else {
      createMutation.mutate(formData, {
        onSuccess: () => setShowEditor(false),
      });
    }
  };

  const handleDelete = (id: string) => {
    deleteMutation.mutate(id, {
      onSuccess: () => setDeleteConfirm(null),
    });
  };

  const generateSlug = (name: string) => {
    return name
      .toLowerCase()
      .trim()
      .replace(/[^\w\s-]/g, '')
      .replace(/[-\s]+/g, '-');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">{tx('Categories')}</h1>
          <p className="text-foreground/60 mt-1">
            {tx('{{count}} categor{{s}}', { count: categories.length, s: categories.length !== 1 ? 'ies' : 'y' })}
          </p>
        </div>
        <button
          onClick={() => openEditor()}
          className="flex items-center gap-2 px-4 py-2.5 bg-primary hover:bg-primary/90 text-primary-foreground rounded-full font-medium transition-colors"
        >
          <PlusIcon className="w-5 h-5" />
          {tx('New Category')}
        </button>
      </div>

      {/* Categories Grid */}
      {isLoading ? (
        <div className="flex items-center justify-center py-20">
          <div className="animate-spin w-6 h-6 border-2 border-primary border-t-transparent rounded-full" />
        </div>
      ) : categories.length === 0 ? (
        <div className="rounded-2xl bg-card border border-border text-center py-20">
          <TagIcon className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
          <p className="text-foreground/60 mb-4">{tx('No categories yet')}</p>
          <button
            onClick={() => openEditor()}
            className="inline-flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-full hover:bg-primary/90 transition-colors"
          >
            <PlusIcon className="w-4 h-4" />
            {tx('Create your first category')}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {categories.map((cat) => (
            <div
              key={cat.id}
              className="relative overflow-hidden rounded-2xl bg-card border border-border p-6 hover:border-foreground/20 transition-colors group"
            >
              {/* Color accent */}
              <div
                className="absolute top-0 start-0 end-0 h-1"
                style={{ backgroundColor: cat.color || '#8B5CF6' }}
              />

              <div className="flex items-start justify-between mb-3">
                <div
                  className="w-7 h-7 flex-shrink-0 rounded-lg flex items-center justify-center"
                  style={{ backgroundColor: `${cat.color || '#8B5CF6'}20` }}
                >
                  <TagIcon className="w-5 h-5" style={{ color: cat.color || '#8B5CF6' }} />
                </div>
                <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                  <button
                    onClick={() => openEditor(cat)}
                    className="p-1.5 text-muted-foreground hover:text-foreground transition-colors"
                  >
                    <PencilSquareIcon className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => setDeleteConfirm(cat.id)}
                    className="p-1.5 text-muted-foreground hover:text-danger transition-colors"
                  >
                    <TrashIcon className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <h3 className="text-foreground font-semibold mb-1">{cat.name}</h3>
              <p className="text-muted-foreground text-sm mb-3 line-clamp-2">
                {tx(cat.description) || tx('No description')}
              </p>

              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>/{cat.slug}</span>
                <span
                  className={`px-2 py-0.5 rounded-full ${cat.is_active ? 'bg-success/20 text-success' : 'bg-muted-foreground/20 text-muted-foreground'}`}
                >
                  {cat.is_active ? tx('Active') : tx('Inactive')}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Editor Modal */}
      {showEditor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="bg-card border border-border rounded-xl w-full max-w-lg">
            <div className="flex items-center justify-between p-4 border-b border-foreground/10">
              <h2 className="text-lg font-semibold text-white">
                {editingCategory ? tx('Edit Category') : tx('New Category')}
              </h2>
              <button
                onClick={() => setShowEditor(false)}
                className="p-2 text-muted-foreground hover:text-foreground"
              >
                <XMarkIcon className="w-5 h-5" />
              </button>
            </div>
            <UnsavedTextNotice unsaved={unsaved} />

            <div className="p-6 space-y-5">
              <div>
                <label className="block text-sm font-medium text-foreground/70 mb-1.5">{tx('Name *')}</label>
                <input
                  type="text"
                  value={formData.name}
                  onChange={(e) => {
                    const name = e.target.value;
                    setFormData((f) => ({
                      ...f,
                      name,
                      slug: f.slug || generateSlug(name),
                    }));
                  }}
                  className="w-full px-4 py-2.5 bg-card border border-border rounded-lg text-foreground placeholder-foreground/30 focus:outline-none focus:border-primary/50"
                  placeholder={tx('Category name')}
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-foreground/70 mb-1.5">{tx('Slug')}</label>
                <input
                  type="text"
                  value={formData.slug}
                  onChange={(e) => setFormData((f) => ({ ...f, slug: e.target.value }))}
                  className="w-full px-4 py-2.5 bg-card border border-border rounded-lg text-foreground placeholder-foreground/30 focus:outline-none focus:border-primary/50"
                  placeholder={tx('category-slug')}
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-foreground/70 mb-1.5">
                  {tx('Description')}
                </label>
                <textarea
                  value={formData.description}
                  onChange={(e) => setFormData((f) => ({ ...f, description: e.target.value }))}
                  rows={3}
                  className="w-full px-4 py-2.5 bg-card border border-border rounded-lg text-foreground placeholder-foreground/30 focus:outline-none focus:border-primary/50 resize-none"
                  placeholder={tx('Category description...')}
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-foreground/70 mb-1.5">{tx('Color')}</label>
                <div className="flex flex-wrap gap-2">
                  {COLOR_PRESETS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setFormData((f) => ({ ...f, color }))}
                      className={`w-6 h-6 rounded-full transition-transform ${formData.color === color ? 'ring-2 ring-foreground ring-offset-2 ring-offset-border scale-110' : 'hover:scale-105'}`}
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-4">
                <div className="flex-1">
                  <label className="block text-sm font-medium text-foreground/70 mb-1.5">
                    {tx('Display Order')}
                  </label>
                  <input
                    type="number"
                    value={formData.display_order}
                    onChange={(e) =>
                      setFormData((f) => ({ ...f, display_order: Number(e.target.value) }))
                    }
                    className="w-full px-4 py-2.5 bg-card border border-border rounded-lg text-foreground focus:outline-none focus:border-primary/50"
                  />
                </div>
                <label className="flex items-center gap-2 cursor-pointer pt-6">
                  <input
                    type="checkbox"
                    checked={formData.is_active}
                    onChange={(e) => setFormData((f) => ({ ...f, is_active: e.target.checked }))}
                    className="w-4 h-4 rounded bg-foreground/5 border-foreground/20 text-primary focus:ring-primary"
                  />
                  <span className="text-sm text-foreground/70">{tx('Active')}</span>
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-3 p-4 border-t border-foreground/10">
              <button
                onClick={() => setShowEditor(false)}
                className="px-4 py-2 text-foreground/60 hover:text-foreground transition-colors"
              >
                {tx('Cancel')}
              </button>
              <button
                onClick={handleSave}
                disabled={
                  !formData.name || createMutation.isPending || updateMutation.isPending
                }
                className="px-4 py-2 bg-primary hover:bg-primary/90 text-primary-foreground rounded-full font-medium transition-colors disabled:opacity-50"
              >
                {createMutation.isPending || updateMutation.isPending
                  ? tx('Saving...')
                  : editingCategory
                    ? tx('Update')
                    : tx('Create')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      {deleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
          <div className="bg-card border border-border rounded-xl p-6 max-w-md w-full mx-4">
            <h3 className="text-lg font-semibold text-white mb-2">{tx('Delete Category')}</h3>
            <p className="text-foreground/60 mb-6">
              {tx('Posts using this category will become uncategorized.')}
            </p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => setDeleteConfirm(null)}
                className="px-4 py-2 text-foreground/60 hover:text-foreground"
              >
                {tx('Cancel')}
              </button>
              <button
                onClick={() => handleDelete(deleteConfirm)}
                disabled={deleteMutation.isPending}
                className="px-4 py-2 bg-danger hover:bg-danger/90 text-white rounded-lg font-medium disabled:opacity-50"
              >
                {deleteMutation.isPending ? tx('Deleting...') : tx('Delete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
