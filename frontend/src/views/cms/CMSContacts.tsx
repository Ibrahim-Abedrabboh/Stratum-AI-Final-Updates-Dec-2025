/**
 * CMS Contact Submissions
 * View and manage contact form submissions
 */

import { useState } from 'react';
import {
  EnvelopeIcon,
  EnvelopeOpenIcon,
  ChatBubbleLeftIcon,
  ExclamationTriangleIcon,
  FunnelIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import {
  CMSContact,
  ContactFilters,
  useAdminContacts,
  useMarkContactRead,
  useMarkContactResponded,
  useMarkContactSpam,
} from '@/api/cms';
import { dateLocale, tx } from '@/i18n/tx';

export default function CMSContacts() {
  const [filters, setFilters] = useState<ContactFilters>({
    page: 1,
    page_size: 20,
    exclude_spam: true,
  });
  const [selectedContact, setSelectedContact] = useState<CMSContact | null>(null);
  const [responseNotes, setResponseNotes] = useState('');

  const { data, isLoading } = useAdminContacts(filters);
  const markReadMutation = useMarkContactRead();
  const markRespondedMutation = useMarkContactResponded();
  const markSpamMutation = useMarkContactSpam();

  const contacts = data?.contacts || [];
  const total = data?.total || 0;
  const totalPages = Math.ceil(total / (filters.page_size || 20));

  const openDetail = (contact: CMSContact) => {
    setSelectedContact(contact);
    setResponseNotes(contact.response_notes || '');
    if (!contact.is_read) {
      markReadMutation.mutate({ id: contact.id, isRead: true });
    }
  };

  const handleMarkResponded = () => {
    if (!selectedContact) return;
    markRespondedMutation.mutate(
      { id: selectedContact.id, isResponded: true, responseNotes },
      {
        onSuccess: () => {
          setSelectedContact(null);
        },
      }
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">{tx('Contact Submissions')}</h1>
          <p className="text-foreground/60 mt-1">{tx('{{total}} message{{s}}', { total, s: total !== 1 ? 's' : '' })}</p>
        </div>
      </div>

      {/* Filter Toggles */}
      <div className="flex gap-3">
        <button
          onClick={() =>
            setFilters((f) => ({
              ...f,
              unread_only: !f.unread_only,
              page: 1,
            }))
          }
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
            filters.unread_only
              ? 'bg-primary/10 text-primary border border-primary/30'
              : 'bg-foreground/5 border border-foreground/10 text-foreground/60 hover:text-foreground'
          }`}
        >
          <FunnelIcon className="w-4 h-4" />
          {tx('Unread Only')}
        </button>
        <button
          onClick={() =>
            setFilters((f) => ({
              ...f,
              exclude_spam: !f.exclude_spam,
              page: 1,
            }))
          }
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
            !filters.exclude_spam
              ? 'bg-warning/20 text-warning border border-warning/30'
              : 'bg-foreground/5 border border-foreground/10 text-foreground/60 hover:text-foreground'
          }`}
        >
          <ExclamationTriangleIcon className="w-4 h-4" />
          {filters.exclude_spam ? tx('Show Spam') : tx('Showing Spam')}
        </button>
      </div>

      {/* Messages List */}
      <div className="rounded-2xl bg-card border border-border overflow-hidden">
        {isLoading ? (
          <div className="flex items-center justify-center py-20">
            <div className="animate-spin w-6 h-6 border-2 border-primary border-t-transparent rounded-full" />
          </div>
        ) : contacts.length === 0 ? (
          <div className="text-center py-20">
            <EnvelopeIcon className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
            <p className="text-foreground/60">{tx('No messages found')}</p>
          </div>
        ) : (
          <div className="divide-y divide-foreground/5">
            {contacts.map((contact) => (
              <button
                key={contact.id}
                onClick={() => openDetail(contact)}
                className={`w-full text-start px-6 py-4 hover:bg-foreground/5 transition-colors ${!contact.is_read ? 'bg-primary/5' : ''}`}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="mt-0.5">
                      {contact.is_read ? (
                        <EnvelopeOpenIcon className="w-5 h-5 text-muted-foreground" />
                      ) : (
                        <EnvelopeIcon className="w-5 h-5 text-primary" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`font-medium ${!contact.is_read ? 'text-foreground' : 'text-foreground/80'}`}
                        >
                          {contact.name}
                        </span>
                        {contact.is_spam && (
                          <span className="px-2 py-0.5 text-xs bg-danger/20 text-danger rounded-full">
                            {tx('Spam')}
                          </span>
                        )}
                        {contact.is_responded && (
                          <span className="px-2 py-0.5 text-xs bg-success/20 text-success rounded-full">
                            {tx('Responded')}
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {contact.email}
                        {contact.company && ` \u2022 ${contact.company}`}
                      </p>
                      {contact.subject && (
                        <p className="text-sm text-foreground/70 mt-1 font-medium">{contact.subject}</p>
                      )}
                      <p className="text-sm text-muted-foreground mt-1 line-clamp-2">{contact.message}</p>
                    </div>
                  </div>
                  <span className="text-xs text-muted-foreground whitespace-nowrap flex-shrink-0">
                    {new Date(contact.created_at).toLocaleDateString(dateLocale())}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between">
          <p className="text-sm text-muted-foreground">
            {tx('Page {{page}} of {{totalPages}}', { page: filters.page, totalPages })}
          </p>
          <div className="flex gap-2">
            <button
              onClick={() => setFilters((f) => ({ ...f, page: (f.page || 1) - 1 }))}
              disabled={filters.page === 1}
              className="px-3 py-1.5 text-sm bg-card border border-border rounded-lg text-foreground/60 hover:bg-foreground/10 disabled:opacity-30 disabled:cursor-not-allowed"
            >
              {tx('Previous')}
            </button>
            <button
              onClick={() => setFilters((f) => ({ ...f, page: (f.page || 1) + 1 }))}
              disabled={filters.page === totalPages}
              className="px-3 py-1.5 text-sm bg-card border border-border rounded-lg text-foreground/60 hover:bg-foreground/10 disabled:opacity-30 disabled:cursor-not-allowed"
            >
              {tx('Next')}
            </button>
          </div>
        </div>
      )}

      {/* Detail Modal */}
      {selectedContact && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="bg-card border border-border rounded-xl w-full max-w-2xl max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between p-4 border-b border-foreground/10">
              <h2 className="text-lg font-semibold text-white">{tx('Message from {{name}}', { name: selectedContact.name })}</h2>
              <button
                onClick={() => setSelectedContact(null)}
                className="p-2 text-muted-foreground hover:text-foreground"
              >
                <XMarkIcon className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              {/* Contact info */}
              <div className="grid grid-cols-2 gap-4 p-4 bg-foreground/5 rounded-xl">
                <div>
                  <p className="text-xs text-muted-foreground mb-1">{tx('Name')}</p>
                  <p className="text-foreground font-medium">{selectedContact.name}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground mb-1">{tx('Email')}</p>
                  <p className="text-foreground">{selectedContact.email}</p>
                </div>
                {selectedContact.company && (
                  <div>
                    <p className="text-xs text-muted-foreground mb-1">{tx('Company')}</p>
                    <p className="text-foreground">{selectedContact.company}</p>
                  </div>
                )}
                {selectedContact.phone && (
                  <div>
                    <p className="text-xs text-muted-foreground mb-1">{tx('Phone')}</p>
                    <p className="text-foreground">{selectedContact.phone}</p>
                  </div>
                )}
                <div>
                  <p className="text-xs text-muted-foreground mb-1">{tx('Received')}</p>
                  <p className="text-foreground">
                    {new Date(selectedContact.created_at).toLocaleString(dateLocale())}
                  </p>
                </div>
                {selectedContact.source_page && (
                  <div>
                    <p className="text-xs text-muted-foreground mb-1">{tx('Source Page')}</p>
                    <p className="text-foreground">{selectedContact.source_page}</p>
                  </div>
                )}
              </div>

              {/* Subject */}
              {selectedContact.subject && (
                <div>
                  <p className="text-xs text-muted-foreground mb-1">{tx('Subject')}</p>
                  <p className="text-foreground font-medium">{selectedContact.subject}</p>
                </div>
              )}

              {/* Message */}
              <div>
                <p className="text-xs text-muted-foreground mb-2">{tx('Message')}</p>
                <div className="p-4 bg-foreground/5 rounded-xl text-foreground/80 whitespace-pre-wrap">
                  {selectedContact.message}
                </div>
              </div>

              {/* Response Notes */}
              <div>
                <label className="block text-xs text-muted-foreground mb-2">{tx('Response Notes')}</label>
                <textarea
                  value={responseNotes}
                  onChange={(e) => setResponseNotes(e.target.value)}
                  rows={3}
                  className="w-full px-4 py-3 bg-card border border-border rounded-lg text-foreground placeholder-foreground/30 focus:outline-none focus:border-primary/50 resize-none"
                  placeholder={tx('Add notes about your response...')}
                />
              </div>
            </div>

            {/* Actions */}
            <div className="flex items-center justify-between p-4 border-t border-foreground/10">
              <button
                onClick={() =>
                  markSpamMutation.mutate(
                    { id: selectedContact.id, isSpam: !selectedContact.is_spam },
                    { onSuccess: () => setSelectedContact(null) }
                  )
                }
                className="flex items-center gap-2 px-3 py-2 text-sm text-warning hover:bg-warning/10 rounded-lg transition-colors"
              >
                <ExclamationTriangleIcon className="w-4 h-4" />
                {selectedContact.is_spam ? tx('Not Spam') : tx('Mark as Spam')}
              </button>
              <div className="flex gap-3">
                <button
                  onClick={() => setSelectedContact(null)}
                  className="px-4 py-2 text-foreground/60 hover:text-foreground"
                >
                  {tx('Close')}
                </button>
                {!selectedContact.is_responded && (
                  <button
                    onClick={handleMarkResponded}
                    disabled={markRespondedMutation.isPending}
                    className="flex items-center gap-2 px-4 py-2 bg-success hover:bg-success/90 text-primary-foreground rounded-lg font-medium transition-colors disabled:opacity-50"
                  >
                    <ChatBubbleLeftIcon className="w-4 h-4" />
                    {markRespondedMutation.isPending ? tx('Saving...') : tx('Mark Responded')}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
