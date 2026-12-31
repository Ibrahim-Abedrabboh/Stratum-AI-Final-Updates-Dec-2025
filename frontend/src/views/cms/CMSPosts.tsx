/**
 * CMS Posts Management
 * List, filter, search, and manage blog posts with workflow actions
 */

import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  DocumentTextIcon,
  FunnelIcon,
  MagnifyingGlassIcon,
  PencilSquareIcon,
  PlusIcon,
  TrashIcon,
} from '@heroicons/react/24/outline';
import {
  AdminPostFilters,
  CMSPost,
  PostStatus,
  useAdminPosts,
  useDeletePost,
  usePublishPost,
  useUnpublishPost,
  useArchivePost,
  useSubmitForReview,
  WORKFLOW_STATUS_CONFIG,
} from '@/api/cms';
import { useCMSPermissions } from '@/hooks/useCMSPermissions';
import { tx } from '@/i18n/tx';

const STATUS_FILTERS: { value: PostStatus | ''; label: string }[] = [
  { value: '', label: 'All Statuses' },
  { value: 'draft', label: 'Draft' },
  { value: 'in_review', label: 'In Review' },
  { value: 'changes_requested', label: 'Changes Requested' },
  { value: 'approved', label: 'Approved' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'published', label: 'Published' },
  { value: 'unpublished', label: 'Unpublished' },
  { value: 'archived', label: 'Archived' },
  { value: 'rejected', label: 'Rejected' },
];

export default function CMSPosts() {
  const navigate = useNavigate();
  const { hasPermission } = useCMSPermissions();
  const [filters, setFilters] = useState<AdminPostFilters>({
    page: 1,
    page_size: 20,
  });
  const [search, setSearch] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);

  const { data, isLoading } = useAdminPosts({
    ...filters,
    search: search || undefined,
  });
  const deleteMutation = useDeletePost();
  const publishMutation = usePublishPost();
  const unpublishMutation = useUnpublishPost();
  const archiveMutation = useArchivePost();
  const submitForReviewMutation = useSubmitForReview();

  const posts = data?.posts || [];
  const total = data?.total || 0;
  const totalPages = Math.ceil(total / (filters.page_size || 20));

  const handleDelete = (id: string) => {
    deleteMutation.mutate(id, {
      onSuccess: () => setDeleteConfirm(null),
    });
  };

  const getQuickAction = (post: CMSPost) => {
    switch (post.status) {
      case 'draft':
        if (!hasPermission('submit_for_review')) return null;
        return {
          label: 'Submit for Review',
          action: () => submitForReviewMutation.mutate({ postId: post.id }),
        };
      case 'approved':
        if (!hasPermission('publish_post')) return null;
        return {
          label: 'Publish',
          action: () => publishMutation.mutate(post.id),
        };
      case 'published':
        if (!hasPermission('publish_post')) return null;
        return {
          label: 'Unpublish',
          action: () => unpublishMutation.mutate(post.id),
        };
      case 'unpublished':
        return {
          label: 'Archive',
          action: () => archiveMutation.mutate(post.id),
        };
      default:
        return null;
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">{tx('Posts')}</h1>
          <p className="text-foreground/60 mt-1">
            {tx('{{total}} post{{s}} total', { total, s: total !== 1 ? 's' : '' })}
          </p>
        </div>
        {hasPermission('create_post') && (
          <Link
            to="/cms/posts/new"
            className="flex items-center gap-2 px-4 py-2.5 bg-primary hover:bg-primary/90 text-primary-foreground rounded-full font-medium transition-colors"
          >
            <PlusIcon className="w-5 h-5" />
            {tx('New Post')}
          </Link>
        )}
      </div>

      {/* Filters Bar */}
      <div className="flex flex-col sm:flex-row gap-4">
        {/* Search */}
        <div className="relative flex-1">
          <MagnifyingGlassIcon className="absolute start-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setFilters((f) => ({ ...f, page: 1 }));
            }}
            placeholder={tx('Search posts...')}
            className="w-full ps-7 pe-4 py-2.5 bg-card border border-border rounded-lg text-foreground placeholder-foreground/40 focus:outline-none focus:border-primary/50"
          />
        </div>

        {/* Status Filter */}
        <div className="relative">
          <FunnelIcon className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <select
            value={filters.status_filter || ''}
            onChange={(e) =>
              setFilters((f) => ({
                ...f,
                status_filter: (e.target.value as PostStatus) || undefined,
                page: 1,
              }))
            }
            className="ps-7 pe-7 py-2.5 bg-card border border-border rounded-lg text-foreground appearance-none focus:outline-none focus:border-primary/50"
          >
            {STATUS_FILTERS.map((s) => (
              <option key={s.value} value={s.value} className="bg-card">
                {tx(s.label)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Posts Table */}
      <div className="rounded-2xl bg-card border border-border overflow-hidden">
        {isLoading ? (
          <div className="flex items-center justify-center py-20">
            <div className="animate-spin w-6 h-6 border-2 border-primary border-t-transparent rounded-full" />
          </div>
        ) : posts.length === 0 ? (
          <div className="text-center py-20">
            <DocumentTextIcon className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
            <p className="text-foreground/60 mb-4">{tx('No posts found')}</p>
            <Link
              to="/cms/posts/new"
              className="inline-flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-full hover:bg-primary/90 transition-colors"
            >
              <PlusIcon className="w-4 h-4" />
              {tx('Create your first post')}
            </Link>
          </div>
        ) : (
          <>
            {/* Table Header */}
            <div className="hidden md:grid grid-cols-12 gap-4 px-6 py-3 border-b border-foreground/10 text-xs font-medium text-muted-foreground uppercase tracking-wider">
              <div className="col-span-5">{tx('Title')}</div>
              <div className="col-span-2">{tx('Status')}</div>
              <div className="col-span-2">{tx('Author')}</div>
              <div className="col-span-1">{tx('Views')}</div>
              <div className="col-span-2 text-end">{tx('Actions')}</div>
            </div>

            {/* Posts List */}
            <div className="divide-y divide-foreground/5">
              {posts.map((post) => {
                const statusConfig = WORKFLOW_STATUS_CONFIG[post.status];
                const quickAction = getQuickAction(post);

                return (
                  <div
                    key={post.id}
                    className="grid grid-cols-1 md:grid-cols-12 gap-4 px-6 py-4 hover:bg-foreground/5 transition-colors items-center"
                  >
                    {/* Title */}
                    <div className="col-span-5 flex items-center gap-3 min-w-0">
                      <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
                        <DocumentTextIcon className="w-5 h-5 text-primary" />
                      </div>
                      <div className="min-w-0">
                        <Link
                          to={`/cms/posts/${post.id}`}
                          className="text-foreground font-medium hover:text-primary transition-colors truncate block"
                        >
                          {post.title}
                        </Link>
                        <p className="text-xs text-muted-foreground truncate">
                          /{post.slug} &middot; {tx(post.content_type.replace('_', ' '))}
                          {post.is_featured && tx(' • Featured')}
                        </p>
                      </div>
                    </div>

                    {/* Status */}
                    <div className="col-span-2">
                      <span
                        className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium ${statusConfig.bgColor} ${statusConfig.color}`}
                      >
                        {tx(statusConfig.label)}
                      </span>
                    </div>

                    {/* Author */}
                    <div className="col-span-2 text-sm text-foreground/60 truncate">
                      {post.author?.name || tx('Unassigned')}
                    </div>

                    {/* Views */}
                    <div className="col-span-1 text-sm text-foreground/60">
                      {post.view_count.toLocaleString()}
                    </div>

                    {/* Actions */}
                    <div className="col-span-2 flex items-center justify-end gap-2">
                      {quickAction && (
                        <button
                          onClick={quickAction.action}
                          className="px-3 py-1.5 text-xs font-medium bg-primary/10 text-primary rounded-lg hover:bg-primary/30 transition-colors"
                        >
                          {tx(quickAction.label)}
                        </button>
                      )}
                      <button
                        onClick={() => navigate(`/cms/posts/${post.id}`)}
                        className="p-1.5 text-muted-foreground hover:text-foreground transition-colors"
                        title={tx('Edit')}
                      >
                        <PencilSquareIcon className="w-4 h-4" />
                      </button>
                      {hasPermission('delete_any_post') && (
                        <button
                          onClick={() => setDeleteConfirm(post.id)}
                          className="p-1.5 text-muted-foreground hover:text-danger transition-colors"
                          title={tx('Delete')}
                        >
                          <TrashIcon className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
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

      {/* Delete Confirmation Modal */}
      {deleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
          <div className="bg-card border border-border rounded-xl p-6 max-w-md w-full mx-4">
            <h3 className="text-lg font-semibold text-white mb-2">{tx('Delete Post')}</h3>
            <p className="text-foreground/60 mb-6">
              {tx('Are you sure you want to delete this post? This action cannot be undone.')}
            </p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => setDeleteConfirm(null)}
                className="px-4 py-2 text-foreground/60 hover:text-foreground transition-colors"
              >
                {tx('Cancel')}
              </button>
              <button
                onClick={() => handleDelete(deleteConfirm)}
                disabled={deleteMutation.isPending}
                className="px-4 py-2 bg-danger hover:bg-danger/90 text-white rounded-lg font-medium transition-colors disabled:opacity-50"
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
