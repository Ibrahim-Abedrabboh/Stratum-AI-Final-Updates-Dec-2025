/**
 * WhatsApp Templates Manager
 * Create, manage, and submit message templates to Meta for approval
 */

import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  PlusIcon,
  CheckCircleIcon,
  ClockIcon,
  XCircleIcon,
  PencilIcon,
  TrashIcon,
  EyeIcon,
  PaperAirplaneIcon,
  XMarkIcon,
  PhotoIcon,
  VideoCameraIcon,
  DocumentIcon,
  ChatBubbleLeftIcon,
} from '@heroicons/react/24/outline';
import { cn } from '@/lib/utils';
import { toast } from '@/components/ui/use-toast';
import { whatsappApi } from '@/services/api';
import { dateLocale, tx } from '@/i18n/tx';

interface Template {
  id: number;
  name: string;
  language: string;
  category: 'MARKETING' | 'UTILITY' | 'AUTHENTICATION';
  header_type: string | null;
  header_content: string | null;
  body_text: string;
  footer_text: string | null;
  buttons: { type: string; text: string; url?: string; phone?: string }[];
  status: 'pending' | 'approved' | 'rejected';
  rejection_reason: string | null;
  usage_count: number;
  created_at: string;
}


const statusConfig = {
  approved: {
    label: 'Approved',
    color: 'text-success',
    bg: 'bg-success/10',
    icon: CheckCircleIcon,
  },
  pending: { label: 'Pending', color: 'text-warning', bg: 'bg-warning/10', icon: ClockIcon },
  rejected: { label: 'Rejected', color: 'text-danger', bg: 'bg-danger/10', icon: XCircleIcon },
};

const categoryConfig = {
  MARKETING: { label: 'Marketing', color: 'text-primary', bg: 'bg-primary/10' },
  UTILITY: { label: 'Utility', color: 'text-info', bg: 'bg-info/10' },
  AUTHENTICATION: { label: 'Authentication', color: 'text-warning', bg: 'bg-warning/10' },
};

export default function WhatsAppTemplates() {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showPreviewModal, setShowPreviewModal] = useState<Template | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  // Fetch templates from backend
  useEffect(() => {
    async function loadTemplates() {
      try {
        const res = await whatsappApi.listTemplates({ page_size: 100 });
        if (res?.data?.items) {
          setTemplates(
            res.data.items.map((t) => ({
              id: t.id,
              name: t.name || '',
              language: t.language || 'en',
              category: (t.category || 'UTILITY') as Template['category'],
              header_type: t.header_type || null,
              header_content: t.header_content || null,
              body_text: t.body_text || '',
              footer_text: ((t as unknown) as Record<string, unknown>).footer_text as string | null || null,
              buttons: (((t as unknown) as Record<string, unknown>).buttons || []) as Template['buttons'],
              status: (t.status || 'pending') as Template['status'],
              rejection_reason: ((t as unknown) as Record<string, unknown>).rejection_reason as string | null || null,
              usage_count: t.usage_count || 0,
              created_at: ((t as unknown) as Record<string, unknown>).created_at as string || new Date().toISOString(),
            })) as Template[]
          );
        }
      } catch {
        // Silently handle
      }
    }
    loadTemplates();
  }, []);

  const filteredTemplates = templates.filter((t) => {
    const matchesCategory = categoryFilter === 'all' || t.category === categoryFilter;
    const matchesStatus = statusFilter === 'all' || t.status === statusFilter;
    return matchesCategory && matchesStatus;
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">{tx('Message Templates')}</h2>
          <p className="text-muted-foreground text-sm">
            {tx('{{count}} approved • {{count2}} pending approval', { count: templates.filter((t) => t.status === 'approved').length, count2: templates.filter((t) => t.status === 'pending').length })}
          </p>
        </div>
        <button
          onClick={() => setShowCreateModal(true)}
          className="flex items-center gap-2 px-4 py-2 bg-whatsapp text-primary-foreground rounded-xl hover:opacity-90 transition-opacity"
        >
          <PlusIcon className="w-4 h-4" />
          {tx('Create Template')}
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-4">
        <div className="flex flex-wrap gap-2">
          <span className="text-sm text-muted-foreground self-center">{tx('Category:')}</span>
          {['all', 'MARKETING', 'UTILITY', 'AUTHENTICATION'].map((cat) => (
            <button
              key={cat}
              onClick={() => setCategoryFilter(cat)}
              className={cn(
                'px-3 py-1.5 rounded-lg text-sm transition-colors',
                categoryFilter === cat
                  ? 'bg-whatsapp text-primary-foreground text-ink'
                  : 'bg-muted/50 text-muted-foreground hover:text-foreground'
              )}
            >
              {cat === 'all' ? tx('All') : tx(categoryConfig[cat as keyof typeof categoryConfig]?.label)}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <span className="text-sm text-muted-foreground self-center">{tx('Status:')}</span>
          {['all', 'approved', 'pending', 'rejected'].map((status) => (
            <button
              key={status}
              onClick={() => setStatusFilter(status)}
              className={cn(
                'px-3 py-1.5 rounded-lg text-sm transition-colors',
                statusFilter === status
                  ? 'bg-whatsapp text-primary-foreground text-ink'
                  : 'bg-muted/50 text-muted-foreground hover:text-foreground'
              )}
            >
              {status === 'all' ? tx('All') : tx(statusConfig[status as keyof typeof statusConfig]?.label)}
            </button>
          ))}
        </div>
      </div>

      {/* Templates Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredTemplates.map((template) => {
          const status = statusConfig[template.status];
          const category = categoryConfig[template.category];
          const StatusIcon = status.icon;

          return (
            <motion.div
              key={template.id}
              layout
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="bg-muted/50 rounded-2xl border border-border p-5 hover:border-foreground/10 transition-colors"
            >
              {/* Header */}
              <div className="flex items-start justify-between mb-4">
                <div>
                  <h3 className="font-semibold mb-1">{tx(template.name)}</h3>
                  <div className="flex gap-2">
                    <span
                      className={cn('px-2 py-0.5 rounded text-xs', category.bg, category.color)}
                    >
                      {tx(category.label)}
                    </span>
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs',
                        status.bg,
                        status.color
                      )}
                    >
                      <StatusIcon className="w-3 h-3" />
                      {tx(status.label)}
                    </span>
                  </div>
                </div>
                <span className="text-xs text-muted-foreground">{template.language.toUpperCase()}</span>
              </div>

              {/* Preview */}
              <div className="bg-whatsapp text-primary-foreground rounded-xl p-3 mb-4 text-sm">
                {template.header_type === 'TEXT' && (
                  <div className="font-bold text-foreground mb-1">{template.header_content}</div>
                )}
                {template.header_type === 'IMAGE' && (
                  <div className="flex items-center gap-2 text-foreground mb-2">
                    <PhotoIcon className="w-4 h-4" /> {tx('Image Header')}
                  </div>
                )}
                <div className="text-foreground whitespace-pre-wrap">
                  {tx(template.body_text.replace(/\{\{(\d+)\}\}/g, (_, n) => `[Variable ${n}]`))}
                </div>
                {template.footer_text && (
                  <div className="text-muted-foreground text-xs mt-2">{template.footer_text}</div>
                )}
                {template.buttons.length > 0 && (
                  <div className="flex gap-2 mt-3 pt-2 border-t border-foreground/10">
                    {template.buttons.map((btn, i) => (
                      <span key={i} className="text-info text-xs">
                        {tx(btn.text)}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Stats */}
              <div className="flex items-center justify-between text-sm mb-4">
                <span className="text-muted-foreground">
                  {tx('Used {{usage_count}} times', { usage_count: template.usage_count.toLocaleString() })}
                </span>
                <span className="text-muted-foreground">
                  {new Date(template.created_at).toLocaleDateString(dateLocale())}
                </span>
              </div>

              {/* Actions */}
              <div className="flex gap-2">
                <button
                  onClick={() => setShowPreviewModal(template)}
                  className="flex-1 flex items-center justify-center gap-2 px-3 py-2 bg-card rounded-lg hover:bg-muted transition-colors text-sm"
                >
                  <EyeIcon className="w-4 h-4" />
                  {tx('Preview')}
                </button>
                {template.status === 'approved' && (
                  <button className="flex-1 flex items-center justify-center gap-2 px-3 py-2 bg-success/20 text-success rounded-lg hover:bg-success/30 transition-colors text-sm">
                    <PaperAirplaneIcon className="w-4 h-4" />
                    {tx('Use')}
                  </button>
                )}
                <button className="p-2 text-muted-foreground hover:bg-foreground/5 rounded-lg transition-colors" aria-label={tx('Edit template')}>
                  <PencilIcon className="w-4 h-4" />
                </button>
                <button className="p-2 text-muted-foreground hover:bg-danger/10 hover:text-danger rounded-lg transition-colors" aria-label={tx('Delete template')}>
                  <TrashIcon className="w-4 h-4" />
                </button>
              </div>
            </motion.div>
          );
        })}
      </div>

      {/* Create Template Modal */}
      <AnimatePresence>
        {showCreateModal && (
          <CreateTemplateModal
            onClose={() => setShowCreateModal(false)}
            onCreate={async (template) => {
              try {
                const res = await whatsappApi.createTemplate({
                  name: template.name,
                  language: template.language,
                  category: template.category,
                  header_type: template.header_type || undefined,
                  header_content: template.header_content || undefined,
                  body_text: template.body_text,
                  footer_text: template.footer_text || undefined,
                  buttons: template.buttons.length > 0 ? template.buttons : undefined,
                });
                const newTemplate = res?.data || template;
                setTemplates((prev) => [{ ...template, id: newTemplate.id || prev.length + 1 }, ...prev]);
                setShowCreateModal(false);
              } catch {
                toast({
                  title: tx('Template not created'),
                  description: tx('Your text is still in the form. Try again.'),
                  variant: 'destructive',
                });
              }
            }}
          />
        )}
      </AnimatePresence>

      {/* Preview Modal */}
      <AnimatePresence>
        {showPreviewModal && (
          <TemplatePreviewModal
            template={showPreviewModal}
            onClose={() => setShowPreviewModal(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

// Create Template Modal
function CreateTemplateModal({
  onClose,
  onCreate,
}: {
  onClose: () => void;
  onCreate: (template: Omit<Template, 'id'>) => void;
}) {
  const [formData, setFormData] = useState({
    name: '',
    language: 'en',
    category: 'UTILITY' as Template['category'],
    header_type: '' as string,
    header_content: '',
    body_text: '',
    footer_text: '',
    buttons: [] as Template['buttons'],
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onCreate({
      ...formData,
      header_type: formData.header_type || null,
      header_content: formData.header_content || null,
      footer_text: formData.footer_text || null,
      status: 'pending',
      rejection_reason: null,
      usage_count: 0,
      created_at: new Date().toISOString(),
    });
  };

  const addButton = (type: string) => {
    if (formData.buttons.length >= 3) return;
    setFormData((prev) => ({
      ...prev,
      buttons: [...prev.buttons, { type, text: '', url: '', phone: '' }],
    }));
  };

  const updateButton = (index: number, updates: Partial<Template['buttons'][0]>) => {
    setFormData((prev) => ({
      ...prev,
      buttons: prev.buttons.map((btn, i) => (i === index ? { ...btn, ...updates } : btn)),
    }));
  };

  const removeButton = (index: number) => {
    setFormData((prev) => ({
      ...prev,
      buttons: prev.buttons.filter((_, i) => i !== index),
    }));
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm overflow-y-auto"
      onClick={onClose}
    >
      <motion.div
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.95, opacity: 0 }}
        className="w-full max-w-2xl bg-muted/50 rounded-2xl border border-border p-6 my-8"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-6">
          <h3 className="text-xl font-semibold">{tx('Create Message Template')}</h3>
          <button onClick={onClose} className="p-2 hover:bg-foreground/5 rounded-lg" aria-label={tx('Close')}>
            <XMarkIcon className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Basic Info */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-muted-foreground mb-2">{tx('Template Name')}</label>
              <input
                type="text"
                required
                placeholder={tx('e.g., order_confirmation')}
                pattern="[a-z0-9_]+"
                value={formData.name}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    name: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_'),
                  })
                }
                className="w-full px-4 py-3 bg-background border border-border rounded-xl focus:border-success/50 focus:outline-none"
              />
              <span className="text-xs text-muted-foreground">{tx('Lowercase, underscores only')}</span>
            </div>
            <div>
              <label className="block text-sm font-medium text-muted-foreground mb-2">{tx('Category')}</label>
              <select
                required
                value={formData.category}
                onChange={(e) =>
                  setFormData({ ...formData, category: e.target.value as Template['category'] })
                }
                className="w-full px-4 py-3 bg-background border border-border rounded-xl focus:border-success/50 focus:outline-none"
              >
                <option value="UTILITY">{tx('Utility - Transactional')}</option>
                <option value="MARKETING">{tx('Marketing - Promotional')}</option>
                <option value="AUTHENTICATION">{tx('Authentication - OTP')}</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-muted-foreground mb-2">{tx('Language')}</label>
            <select
              value={formData.language}
              onChange={(e) => setFormData({ ...formData, language: e.target.value })}
              className="w-full px-4 py-3 bg-background border border-border rounded-xl focus:border-success/50 focus:outline-none"
            >
              <option value="en">{tx('English')}</option>
              <option value="ar">{tx('Arabic')}</option>
              <option value="es">{tx('Spanish')}</option>
              <option value="fr">{tx('French')}</option>
              <option value="de">{tx('German')}</option>
            </select>
          </div>

          {/* Header */}
          <div>
            <label className="block text-sm font-medium text-muted-foreground mb-2">
              {tx('Header (Optional)')}
            </label>
            <div className="flex gap-2 mb-2">
              {[
                { value: '', label: 'None', icon: XMarkIcon },
                { value: 'TEXT', label: 'Text', icon: ChatBubbleLeftIcon },
                { value: 'IMAGE', label: 'Image', icon: PhotoIcon },
                { value: 'VIDEO', label: 'Video', icon: VideoCameraIcon },
                { value: 'DOCUMENT', label: 'Document', icon: DocumentIcon },
              ].map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() =>
                    setFormData({ ...formData, header_type: opt.value, header_content: '' })
                  }
                  className={cn(
                    'flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm transition-colors',
                    formData.header_type === opt.value
                      ? 'bg-whatsapp text-primary-foreground text-ink'
                      : 'bg-card text-muted-foreground hover:text-foreground'
                  )}
                >
                  <opt.icon className="w-4 h-4" />
                  {tx(opt.label)}
                </button>
              ))}
            </div>
            {formData.header_type === 'TEXT' && (
              <input
                type="text"
                placeholder={tx('Header text (max 60 chars)')}
                maxLength={60}
                value={formData.header_content}
                onChange={(e) => setFormData({ ...formData, header_content: e.target.value })}
                className="w-full px-4 py-3 bg-background border border-border rounded-xl focus:border-success/50 focus:outline-none"
              />
            )}
            {['IMAGE', 'VIDEO', 'DOCUMENT'].includes(formData.header_type) && (
              <input
                type="url"
                placeholder={tx('Media URL for preview')}
                value={formData.header_content}
                onChange={(e) => setFormData({ ...formData, header_content: e.target.value })}
                className="w-full px-4 py-3 bg-background border border-border rounded-xl focus:border-success/50 focus:outline-none"
              />
            )}
          </div>

          {/* Body */}
          <div>
            <label className="block text-sm font-medium text-muted-foreground mb-2">{tx('Body Text')}</label>
            <textarea
              required
              rows={4}
              maxLength={1024}
              placeholder={tx('Hi {{1}}, your order #{{2}} has been confirmed...')}
              value={formData.body_text}
              onChange={(e) => setFormData({ ...formData, body_text: e.target.value })}
              className="w-full px-4 py-3 bg-background border border-border rounded-xl focus:border-success/50 focus:outline-none resize-none"
            />
            <span className="text-xs text-muted-foreground">
              {tx('Use {{1}}, {{2}} for variables. {{count}}/1024', { count: formData.body_text.length })}
            </span>
          </div>

          {/* Footer */}
          <div>
            <label className="block text-sm font-medium text-muted-foreground mb-2">
              {tx('Footer (Optional)')}
            </label>
            <input
              type="text"
              maxLength={60}
              placeholder={tx('e.g., Reply STOP to unsubscribe')}
              value={formData.footer_text}
              onChange={(e) => setFormData({ ...formData, footer_text: e.target.value })}
              className="w-full px-4 py-3 bg-background border border-border rounded-xl focus:border-success/50 focus:outline-none"
            />
          </div>

          {/* Buttons */}
          <div>
            <label className="block text-sm font-medium text-muted-foreground mb-2">
              {tx('Buttons (Optional, max 3)')}
            </label>
            <div className="space-y-2 mb-2">
              {formData.buttons.map((btn, i) => (
                <div key={i} className="flex gap-2 items-center">
                  <input
                    type="text"
                    placeholder={tx('Button text')}
                    maxLength={25}
                    value={btn.text}
                    onChange={(e) => updateButton(i, { text: e.target.value })}
                    className="flex-1 px-3 py-2 bg-background border border-border rounded-lg text-sm"
                  />
                  {btn.type === 'URL' && (
                    <input
                      type="url"
                      placeholder={tx('URL')}
                      value={btn.url}
                      onChange={(e) => updateButton(i, { url: e.target.value })}
                      className="flex-1 px-3 py-2 bg-background border border-border rounded-lg text-sm"
                    />
                  )}
                  {btn.type === 'PHONE_NUMBER' && (
                    <input
                      type="tel"
                      placeholder={tx('Phone')}
                      value={btn.phone}
                      onChange={(e) => updateButton(i, { phone: e.target.value })}
                      className="flex-1 px-3 py-2 bg-background border border-border rounded-lg text-sm"
                    />
                  )}
                  <span className="text-xs text-muted-foreground w-16">{tx(btn.type)}</span>
                  <button
                    type="button"
                    onClick={() => removeButton(i)}
                    className="p-2 text-danger hover:bg-danger/10 rounded-lg"
                  >
                    <XMarkIcon className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
            {formData.buttons.length < 3 && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => addButton('QUICK_REPLY')}
                  className="px-3 py-1.5 bg-card rounded-lg text-sm hover:bg-muted"
                >
                  {tx('+ Quick Reply')}
                </button>
                <button
                  type="button"
                  onClick={() => addButton('URL')}
                  className="px-3 py-1.5 bg-card rounded-lg text-sm hover:bg-muted"
                >
                  {tx('+ URL Button')}
                </button>
                <button
                  type="button"
                  onClick={() => addButton('PHONE_NUMBER')}
                  className="px-3 py-1.5 bg-card rounded-lg text-sm hover:bg-muted"
                >
                  {tx('+ Call Button')}
                </button>
              </div>
            )}
          </div>

          {/* Submit */}
          <div className="flex gap-3 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-3 bg-card border border-border rounded-xl hover:bg-muted transition-colors"
            >
              {tx('Cancel')}
            </button>
            <button
              type="submit"
              className="flex-1 px-4 py-3 bg-whatsapp text-primary-foreground rounded-xl hover:opacity-90 transition-opacity font-medium"
            >
              {tx('Create & Submit to Meta')}
            </button>
          </div>
        </form>
      </motion.div>
    </motion.div>
  );
}

// Template Preview Modal
function TemplatePreviewModal({ template, onClose }: { template: Template; onClose: () => void }) {
  const [sampleValues, setSampleValues] = useState<string[]>(['John', '12345', '2-3']);

  const getPreviewText = (text: string) => {
    return text.replace(/\{\{(\d+)\}\}/g, (_, n) => {
      const idx = parseInt(n) - 1;
      return sampleValues[idx] || `[${n}]`;
    });
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      onClick={onClose}
    >
      <motion.div
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.95, opacity: 0 }}
        className="w-full max-w-lg bg-muted/50 rounded-2xl border border-border p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-6">
          <h3 className="text-xl font-semibold">{tx('Template Preview')}</h3>
          <button onClick={onClose} className="p-2 hover:bg-foreground/5 rounded-lg" aria-label={tx('Close')}>
            <XMarkIcon className="w-5 h-5" />
          </button>
        </div>

        {/* WhatsApp Style Preview */}
        <div
          className="bg-background rounded-2xl p-4 mb-6"
          style={{
            backgroundImage:
              'url("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFklEQVR42mNkYPhfz0AEYBxVOGoFAC6pBAt7z0yRAAAAAElFTkSuQmCC")',
          }}
        >
          <div className="bg-whatsapp text-primary-foreground rounded-lg p-3 max-w-72 ms-auto">
            {template.header_type === 'TEXT' && (
              <div className="font-bold text-foreground mb-2">
                {tx(getPreviewText(template.header_content || ''))}
              </div>
            )}
            {template.header_type === 'IMAGE' && (
              <div className="bg-success/10 rounded-lg h-32 flex items-center justify-center mb-2">
                <PhotoIcon className="w-6 h-6 text-muted-foreground" />
              </div>
            )}
            <div className="text-foreground text-sm whitespace-pre-wrap">
              {tx(getPreviewText(template.body_text))}
            </div>
            {template.footer_text && (
              <div className="text-muted-foreground text-xs mt-2">{template.footer_text}</div>
            )}
            <div className="text-end text-xs text-muted-foreground mt-1">
              {new Date().toLocaleTimeString(dateLocale([]), { hour: '2-digit', minute: '2-digit' })}
            </div>
          </div>
          {template.buttons.length > 0 && (
            <div className="bg-whatsapp text-primary-foreground rounded-lg mt-1 max-w-72 ms-auto divide-y divide-foreground/10">
              {template.buttons.map((btn, i) => (
                <div key={i} className="text-center py-2 text-info text-sm">
                  {tx(btn.text)}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Sample Values Editor */}
        <div className="space-y-3">
          <h4 className="font-medium text-sm text-muted-foreground">{tx('Sample Variable Values')}</h4>
          {[1, 2, 3].map((num) => (
            <div key={num} className="flex items-center gap-3">
              <span className="text-sm text-muted-foreground w-16">{`{{${num}}}`}</span>
              <input
                type="text"
                value={sampleValues[num - 1] || ''}
                onChange={(e) => {
                  const newValues = [...sampleValues];
                  newValues[num - 1] = e.target.value;
                  setSampleValues(newValues);
                }}
                placeholder={tx('Value for variable {{num}}', { num })}
                className="flex-1 px-3 py-2 bg-background border border-border rounded-lg text-sm"
              />
            </div>
          ))}
        </div>

        <button
          onClick={onClose}
          className="w-full mt-6 px-4 py-3 bg-card border border-border rounded-xl hover:bg-muted transition-colors"
        >
          {tx('Close')}
        </button>
      </motion.div>
    </motion.div>
  );
}
