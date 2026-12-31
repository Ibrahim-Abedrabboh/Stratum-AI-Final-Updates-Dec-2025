/**
 * WhatsApp Contacts Manager
 * Manage WhatsApp Business contacts with import, search, and opt-in management
 */

import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  MagnifyingGlassIcon,
  PlusIcon,
  ArrowUpTrayIcon,
  CheckCircleIcon,
  XCircleIcon,
  ClockIcon,
  PhoneIcon,
  TrashIcon,
  PencilIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  XMarkIcon,
  DocumentArrowDownIcon,
} from '@heroicons/react/24/outline';
import { cn } from '@/lib/utils';
import { toast } from '@/components/ui/use-toast';
import { whatsappApi } from '@/services/api';
import { dateLocale, tx } from '@/i18n/tx';

interface Contact {
  id: number;
  phone_number: string;
  country_code: string;
  display_name: string | null;
  opt_in_status: 'pending' | 'opted_in' | 'opted_out';
  message_count: number;
  last_message_at: string | null;
  created_at: string;
}


const statusConfig = {
  opted_in: {
    label: 'Opted In',
    color: 'text-success',
    bg: 'bg-success/10',
    icon: CheckCircleIcon,
  },
  pending: { label: 'Pending', color: 'text-warning', bg: 'bg-warning/10', icon: ClockIcon },
  opted_out: { label: 'Opted Out', color: 'text-danger', bg: 'bg-danger/10', icon: XCircleIcon },
};

export default function WhatsAppContacts() {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [showAddModal, setShowAddModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [selectedContacts, setSelectedContacts] = useState<number[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 10;

  // Fetch contacts from backend
  useEffect(() => {
    async function loadContacts() {
      try {
        const res = await whatsappApi.listContacts({ page_size: 200 });
        if (res?.data?.items) {
          setContacts(
            res.data.items.map((c) => ({
              id: c.id,
              phone_number: c.phone_number || '',
              country_code: c.country_code || 'US',
              display_name: c.display_name || null,
              opt_in_status: (c.opt_in_status || 'pending') as Contact['opt_in_status'],
              message_count: c.message_count || 0,
              last_message_at: c.last_message_at || null,
              created_at: c.created_at || new Date().toISOString(),
            })) as Contact[]
          );
        }
      } catch {
        // Silently handle — empty state will show
      }
    }
    loadContacts();
  }, []);

  const filteredContacts = contacts.filter((contact) => {
    const matchesSearch =
      contact.phone_number.includes(search) ||
      (contact.display_name?.toLowerCase().includes(search.toLowerCase()) ?? false);
    const matchesStatus = statusFilter === 'all' || contact.opt_in_status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const totalPages = Math.ceil(filteredContacts.length / pageSize);
  const paginatedContacts = filteredContacts.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

  const handleSelectAll = () => {
    if (selectedContacts.length === paginatedContacts.length) {
      setSelectedContacts([]);
    } else {
      setSelectedContacts(paginatedContacts.map((c) => c.id));
    }
  };

  const handleToggleSelect = (id: number) => {
    setSelectedContacts((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  const handleOptIn = async (id: number) => {
    try {
      await whatsappApi.optInContact(id);
      setContacts((prev) =>
        prev.map((c) => (c.id === id ? { ...c, opt_in_status: 'opted_in' as const } : c))
      );
    } catch {
      toast({ title: tx('Contact not opted in'), description: tx('Try again.'), variant: 'destructive' });
    }
  };

  const handleOptOut = async (id: number) => {
    try {
      await whatsappApi.optOutContact(id);
      setContacts((prev) =>
        prev.map((c) => (c.id === id ? { ...c, opt_in_status: 'opted_out' as const } : c))
      );
    } catch {
      toast({
        title: tx('Contact not opted out'),
        description: tx('They can still receive messages. Try again.'),
        variant: 'destructive',
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Actions */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">{tx('Contact Management')}</h2>
          <p className="text-muted-foreground text-sm">
            {tx('{{count}} contacts • {{count2}} opted in', { count: filteredContacts.length, count2: contacts.filter((c) => c.opt_in_status === 'opted_in').length })}
          </p>
        </div>
        <div className="flex gap-3">
          <button
            onClick={() => setShowImportModal(true)}
            className="flex items-center gap-2 px-4 py-2 bg-card border border-border rounded-xl hover:bg-muted transition-colors"
          >
            <ArrowUpTrayIcon className="w-4 h-4" />
            {tx('Import CSV')}
          </button>
          <button
            onClick={() => setShowAddModal(true)}
            className="flex items-center gap-2 px-4 py-2 bg-whatsapp text-primary-foreground rounded-xl hover:opacity-90 transition-opacity"
          >
            <PlusIcon className="w-4 h-4" />
            {tx('Add Contact')}
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col md:flex-row gap-4">
        <div className="relative flex-1">
          <MagnifyingGlassIcon className="absolute start-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
          <input
            type="text"
            placeholder={tx('Search by phone or name...')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full ps-7 pe-4 py-3 bg-muted/50 border border-border rounded-xl focus:border-success/50 focus:outline-none transition-colors"
          />
        </div>
        <div className="flex gap-2">
          {['all', 'opted_in', 'pending', 'opted_out'].map((status) => (
            <button
              key={status}
              onClick={() => setStatusFilter(status)}
              className={cn(
                'px-4 py-2 rounded-xl transition-colors text-sm font-medium',
                statusFilter === status
                  ? 'bg-whatsapp text-primary-foreground text-ink'
                  : 'bg-muted/50 text-muted-foreground hover:text-foreground border border-foreground/10'
              )}
            >
              {status === 'all' ? tx('All') : tx(statusConfig[status as keyof typeof statusConfig]?.label)}
            </button>
          ))}
        </div>
      </div>

      {/* Bulk Actions */}
      {selectedContacts.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex items-center gap-4 p-4 bg-success/10 border border-success/20 rounded-xl"
        >
          <span className="text-sm">{tx('{{count}} selected', { count: selectedContacts.length })}</span>
          <div className="flex gap-2">
            <button className="px-3 py-1.5 text-sm bg-success/20 text-success rounded-lg hover:bg-success/30">
              {tx('Opt In Selected')}
            </button>
            <button className="px-3 py-1.5 text-sm bg-danger/20 text-danger rounded-lg hover:bg-danger/30">
              {tx('Opt Out Selected')}
            </button>
            <button className="px-3 py-1.5 text-sm bg-info/20 text-info rounded-lg hover:bg-info/30">
              {tx('Export Selected')}
            </button>
          </div>
        </motion.div>
      )}

      {/* Contacts Table */}
      <div className="bg-muted/50 rounded-2xl border border-border overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-foreground/5">
                <th className="p-4 text-start">
                  <input
                    type="checkbox"
                    checked={
                      selectedContacts.length === paginatedContacts.length &&
                      paginatedContacts.length > 0
                    }
                    onChange={handleSelectAll}
                    className="rounded border-foreground/20 bg-transparent"
                  />
                </th>
                <th className="p-4 text-start text-sm font-medium text-muted-foreground">{tx('Contact')}</th>
                <th className="p-4 text-start text-sm font-medium text-muted-foreground">{tx('Phone')}</th>
                <th className="p-4 text-start text-sm font-medium text-muted-foreground">{tx('Status')}</th>
                <th className="p-4 text-start text-sm font-medium text-muted-foreground">{tx('Messages')}</th>
                <th className="p-4 text-start text-sm font-medium text-muted-foreground">{tx('Last Contact')}</th>
                <th className="p-4 text-end text-sm font-medium text-muted-foreground">{tx('Actions')}</th>
              </tr>
            </thead>
            <tbody>
              {paginatedContacts.map((contact) => {
                const status = statusConfig[contact.opt_in_status];
                const StatusIcon = status.icon;
                return (
                  <tr
                    key={contact.id}
                    className="border-b border-foreground/5 hover:bg-foreground/[0.02] transition-colors"
                  >
                    <td className="p-4">
                      <input
                        type="checkbox"
                        checked={selectedContacts.includes(contact.id)}
                        onChange={() => handleToggleSelect(contact.id)}
                        className="rounded border-foreground/20 bg-transparent"
                      />
                    </td>
                    <td className="p-4">
                      <div className="flex items-center gap-3">
                        <div className="w-7 h-7 flex-shrink-0 rounded-full bg-whatsapp text-primary-foreground flex items-center justify-center font-medium">
                          {tx(contact.display_name?.[0]) || contact.phone_number[1]}
                        </div>
                        <div>
                          <div className="font-medium">{contact.display_name || tx('Unknown')}</div>
                          <div className="text-xs text-muted-foreground">{contact.country_code}</div>
                        </div>
                      </div>
                    </td>
                    <td className="p-4">
                      <div className="flex items-center gap-2 text-foreground">
                        <PhoneIcon className="w-4 h-4" />
                        {contact.phone_number}
                      </div>
                    </td>
                    <td className="p-4">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium',
                          status.bg,
                          status.color
                        )}
                      >
                        <StatusIcon className="w-3.5 h-3.5" />
                        {tx(status.label)}
                      </span>
                    </td>
                    <td className="p-4 text-foreground">{contact.message_count}</td>
                    <td className="p-4 text-muted-foreground text-sm">
                      {contact.last_message_at
                        ? new Date(contact.last_message_at).toLocaleDateString(dateLocale())
                        : tx('Never')}
                    </td>
                    <td className="p-4">
                      <div className="flex items-center justify-end gap-2">
                        {contact.opt_in_status !== 'opted_in' && (
                          <button
                            onClick={() => handleOptIn(contact.id)}
                            aria-label={tx('Opt in')}
                            className="p-2 text-success hover:bg-success/10 rounded-lg transition-colors"
                            title={tx('Opt In')}
                          >
                            <CheckCircleIcon className="w-4 h-4" />
                          </button>
                        )}
                        {contact.opt_in_status !== 'opted_out' && (
                          <button
                            onClick={() => handleOptOut(contact.id)}
                            aria-label={tx('Opt out')}
                            className="p-2 text-danger hover:bg-danger/10 rounded-lg transition-colors"
                            title={tx('Opt Out')}
                          >
                            <XCircleIcon className="w-4 h-4" />
                          </button>
                        )}
                        <button aria-label={tx('Edit contact')} className="p-2 text-muted-foreground hover:bg-foreground/5 rounded-lg transition-colors">
                          <PencilIcon className="w-4 h-4" />
                        </button>
                        <button aria-label={tx('Delete contact')} className="p-2 text-muted-foreground hover:bg-danger/10 hover:text-danger rounded-lg transition-colors">
                          <TrashIcon className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between p-4 border-t border-foreground/5">
          <span className="text-sm text-muted-foreground">
            {tx('Showing {{currentPage}}-{{currentPage2}} of {{count}}', { currentPage: (currentPage - 1) * pageSize + 1, currentPage2: Math.min(currentPage * pageSize, filteredContacts.length), count: filteredContacts.length })}
          </span>
          <div className="flex gap-2">
            <button
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={currentPage === 1}
              aria-label={tx('Previous page')}
              className="p-2 bg-card rounded-lg disabled:opacity-50 hover:bg-muted transition-colors"
            >
              <ChevronLeftIcon className="rtl-flip w-4 h-4" />
            </button>
            <button
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage === totalPages}
              aria-label={tx('Next page')}
              className="p-2 bg-card rounded-lg disabled:opacity-50 hover:bg-muted transition-colors"
            >
              <ChevronRightIcon className="rtl-flip w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Add Contact Modal */}
      <AnimatePresence>
        {showAddModal && (
          <AddContactModal
            onClose={() => setShowAddModal(false)}
            onAdd={async (contact) => {
              try {
                const res = await whatsappApi.createContact({
                  phone_number: contact.phone_number,
                  country_code: contact.country_code,
                  display_name: contact.display_name || undefined,
                });
                const newContact = res?.data || contact;
                setContacts((prev) => [{ ...contact, id: newContact.id || prev.length + 1 }, ...prev]);
                setShowAddModal(false);
              } catch {
                toast({
                  title: tx('Contact not added'),
                  description: tx('Check the number and try again.'),
                  variant: 'destructive',
                });
              }
            }}
          />
        )}
      </AnimatePresence>

      {/* Import Modal */}
      <AnimatePresence>
        {showImportModal && (
          <ImportContactsModal
            onClose={() => setShowImportModal(false)}
            onImport={() =>
              // Nothing reads the file yet, so say so instead of closing as if it worked.
              toast({
                title: tx('No contacts were imported'),
                description: tx('CSV import is not available on this page yet.'),
                variant: 'destructive',
              })
            }
          />
        )}
      </AnimatePresence>
    </div>
  );
}

// Add Contact Modal
function AddContactModal({
  onClose,
  onAdd,
}: {
  onClose: () => void;
  onAdd: (contact: Omit<Contact, 'id'>) => void;
}) {
  const [formData, setFormData] = useState({
    phone_number: '',
    country_code: 'US',
    display_name: '',
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onAdd({
      ...formData,
      opt_in_status: 'pending',
      message_count: 0,
      last_message_at: null,
      created_at: new Date().toISOString(),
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
        className="w-full max-w-md bg-muted/50 rounded-2xl border border-border p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-6">
          <h3 className="text-xl font-semibold">{tx('Add Contact')}</h3>
          <button onClick={onClose} aria-label={tx('Close')} className="p-2 hover:bg-foreground/5 rounded-lg">
            <XMarkIcon className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-muted-foreground mb-2">{tx('Phone Number')}</label>
            <input
              type="tel"
              required
              placeholder="+1234567890"
              value={formData.phone_number}
              onChange={(e) => setFormData({ ...formData, phone_number: e.target.value })}
              className="w-full px-4 py-3 bg-background border border-border rounded-xl focus:border-success/50 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-muted-foreground mb-2">{tx('Country Code')}</label>
            <select
              value={formData.country_code}
              onChange={(e) => setFormData({ ...formData, country_code: e.target.value })}
              className="w-full px-4 py-3 bg-background border border-border rounded-xl focus:border-success/50 focus:outline-none"
            >
              <option value="US">{tx('United States (+1)')}</option>
              <option value="GB">{tx('United Kingdom (+44)')}</option>
              <option value="AE">{tx('UAE (+971)')}</option>
              <option value="SA">{tx('Saudi Arabia (+966)')}</option>
              <option value="FR">{tx('France (+33)')}</option>
              <option value="DE">{tx('Germany (+49)')}</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-muted-foreground mb-2">{tx('Display Name')}</label>
            <input
              type="text"
              placeholder={tx('John Doe')}
              value={formData.display_name}
              onChange={(e) => setFormData({ ...formData, display_name: e.target.value })}
              className="w-full px-4 py-3 bg-background border border-border rounded-xl focus:border-success/50 focus:outline-none"
            />
          </div>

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
              {tx('Add Contact')}
            </button>
          </div>
        </form>
      </motion.div>
    </motion.div>
  );
}

// Import Contacts Modal
function ImportContactsModal({
  onClose,
  onImport,
}: {
  onClose: () => void;
  onImport: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const droppedFile = e.dataTransfer.files[0];
    if (droppedFile?.type === 'text/csv') {
      setFile(droppedFile);
    }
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
          <h3 className="text-xl font-semibold">{tx('Import Contacts')}</h3>
          <button onClick={onClose} aria-label={tx('Close')} className="p-2 hover:bg-foreground/5 rounded-lg">
            <XMarkIcon className="w-5 h-5" />
          </button>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={cn(
            'border-2 border-dashed rounded-xl p-8 text-center transition-colors',
            isDragging ? 'border-success bg-success/5' : 'border-foreground/10',
            file ? 'border-success bg-success/5' : ''
          )}
        >
          {file ? (
            <div className="flex items-center justify-center gap-3">
              <DocumentArrowDownIcon className="w-6 h-6 text-success" />
              <div>
                <div className="font-medium">{file.name}</div>
                <div className="text-sm text-muted-foreground">{tx('{{size}} KB', { size: (file.size / 1024).toFixed(1) })}</div>
              </div>
            </div>
          ) : (
            <>
              <ArrowUpTrayIcon className="w-12 h-12 mx-auto mb-4 text-muted-foreground" />
              <p className="text-muted-foreground mb-2">{tx('Drag and drop your CSV file here')}</p>
              <p className="text-sm text-muted-foreground">{tx('or')}</p>
              <label className="inline-block mt-3 px-4 py-2 bg-whatsapp text-primary-foreground rounded-lg cursor-pointer hover:opacity-90">
                {tx('Browse Files')}
                <input
                  type="file"
                  accept=".csv"
                  className="hidden"
                  onChange={(e) => setFile(e.target.files?.[0] || null)}
                />
              </label>
            </>
          )}
        </div>

        <div className="mt-4 p-4 bg-background rounded-xl">
          <h4 className="font-medium mb-2">{tx('CSV Format Required:')}</h4>
          <code className="text-sm text-muted-foreground">
            phone_number,country_code,display_name
            <br />
            +1234567890,US,John Doe
            <br />
            +447123456789,GB,Jane Smith
          </code>
        </div>

        <div className="flex gap-3 mt-6">
          <button
            onClick={onClose}
            className="flex-1 px-4 py-3 bg-card border border-border rounded-xl hover:bg-muted transition-colors"
          >
            {tx('Cancel')}
          </button>
          <button
            onClick={onImport}
            disabled={!file}
            className="flex-1 px-4 py-3 bg-whatsapp text-primary-foreground rounded-xl hover:opacity-90 transition-opacity font-medium disabled:opacity-50"
          >
            {tx('Import Contacts')}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}
