import React, { useState, useMemo, useRef, memo, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Search,
  Upload,
  Grid,
  List,
  MoreHorizontal,
  Image as ImageIcon,
  Video,
  FileText,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  Download,
  Trash2,
  Copy,
  Tag,
  Loader2,
} from 'lucide-react'
import { LoadError } from '@/components/ui/LoadError'
import { toast } from '@/components/ui/use-toast'
import { cn, formatCompactNumber, formatPercent } from '@/lib/utils'
import { useAssets, useBulkDeleteAssets, useBulkTagAssets, useUploadAsset } from '@/api/hooks'

import { isStoredFile } from '@/api/assetFiles'
import { AssetMedia, AssetPreviewDialog } from '@/components/assets/AssetMedia'
import { downloadAsset } from '@/components/assets/downloadAsset'
import { tx } from '@/i18n/tx'

type AssetType = 'image' | 'video' | 'copy'
type AssetStatus = 'active' | 'paused' | 'fatigued' | 'draft'

interface Asset {
  id: number
  name: string
  type: AssetType
  status: AssetStatus
  fileUrl: string
  thumbnailUrl?: string
  impressions: number
  ctr: number
  fatigueScore: number
  campaigns: string[]
  createdAt: string
  dimensions?: string
  duration?: string
}


type ViewMode = 'grid' | 'list'

const TypeIcon = memo(function TypeIcon({ type }: { type: AssetType }) {
  switch (type) {
    case 'image':
      return <ImageIcon className="w-4 h-4" />
    case 'video':
      return <Video className="w-4 h-4" />
    case 'copy':
      return <FileText className="w-4 h-4" />
  }
})

const StatusBadge = memo(function StatusBadge({ status }: { status: AssetStatus }) {
  const config: Record<AssetStatus, { color: string; icon: React.ComponentType<{ className?: string }>; label: string }> = {
    active: { color: 'bg-green-500/10 text-green-500', icon: CheckCircle2, label: 'Active' },
    paused: { color: 'bg-amber-500/10 text-amber-500', icon: Clock, label: 'Paused' },
    fatigued: { color: 'bg-red-500/10 text-red-500', icon: AlertTriangle, label: 'Fatigued' },
    draft: { color: 'bg-gray-500/10 text-gray-500', icon: FileText, label: 'Draft' },
  }
  const { color, icon: Icon, label } = config[status]
  return (
    <span className={cn('px-2 py-1 rounded-full text-xs font-medium inline-flex items-center gap-1', color)}>
      <Icon className="w-3 h-3" />
      {tx(label)}
    </span>
  )
})

function getFatigueColor(score: number) {
  if (score >= 70) return 'text-red-500 bg-red-500'
  if (score >= 40) return 'text-amber-500 bg-amber-500'
  return 'text-green-500 bg-green-500'
}

function handleCopyLink(asset: Asset) {
  navigator.clipboard.writeText(asset.fileUrl)
}

const AssetGridCard = memo(function AssetGridCard({
  asset,
  isSelected,
  onToggleSelect,
  onPreview,
  fatigueLabel,
}: {
  asset: Asset
  isSelected: boolean
  onToggleSelect: (id: number) => void
  onPreview: (asset: Asset) => void
  fatigueLabel: string
}) {
  return (
    <div
      className={cn(
        'rounded-xl border bg-card overflow-hidden hover:shadow-md transition-shadow',
        isSelected && 'ring-2 ring-primary'
      )}
    >
      {/* Thumbnail */}
      <div className="relative aspect-video bg-muted">
        <AssetMedia asset={asset} className="w-full h-full object-cover" />
        <div className="absolute top-2 start-2">
          <input
            type="checkbox"
            checked={isSelected}
            onChange={() => onToggleSelect(asset.id)}
            className="rounded border-foreground/50 bg-black/30"
          />
        </div>
        <div className="absolute top-2 end-2">
          <StatusBadge status={asset.status} />
        </div>
        <div className="absolute bottom-2 start-2 flex items-center gap-1 px-2 py-1 rounded bg-black/50 text-white text-xs">
          <TypeIcon type={asset.type} />
          <span>{asset.dimensions || asset.duration || tx('Copy')}</span>
        </div>
      </div>

      {/* Details */}
      <div className="p-4">
        <h4 className="font-medium text-sm truncate mb-2">{asset.name}</h4>

        <div className="flex items-center justify-between text-sm mb-3">
          <div className="flex items-center gap-1 text-muted-foreground">
            <Eye className="w-3 h-3" />
            <span>{formatCompactNumber(asset.impressions)}</span>
          </div>
          <div className="text-muted-foreground">
            {tx('CTR:')} <span className="font-medium">{formatPercent(asset.ctr)}</span>
          </div>
        </div>

        {/* Fatigue Score */}
        {asset.status !== 'draft' && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">{tx(fatigueLabel)}</span>
              <span className={cn('font-medium', getFatigueColor(asset.fatigueScore).split(' ')[0])}>
                {asset.fatigueScore}%
              </span>
            </div>
            <div className="h-1.5 bg-muted rounded-full overflow-hidden">
              <div
                className={cn('h-full rounded-full', getFatigueColor(asset.fatigueScore).split(' ')[1])}
                style={{ width: `${asset.fatigueScore}%` }}
              />
            </div>
          </div>
        )}

        {/* Actions */}
        <div className="flex items-center justify-between mt-4 pt-3 border-t">
          <div className="flex gap-1">
            <button
              onClick={() => onPreview(asset)}
              className="p-2.5 rounded hover:bg-muted transition-colors"
              title={tx('Preview')}
              aria-label={tx('Preview asset')}
            >
              <Eye className="w-4 h-4" />
            </button>
            {/* An uploaded file is private, so it has no link to share. */}
            {asset.fileUrl && !isStoredFile(asset.fileUrl) && (
              <button
                onClick={() => handleCopyLink(asset)}
                className="p-2.5 rounded hover:bg-muted transition-colors"
                title={tx('Copy link')}
                aria-label={tx('Copy link')}
              >
                <Copy className="w-4 h-4" />
              </button>
            )}
            <button
              onClick={() => downloadAsset(asset)}
              className="p-2.5 rounded hover:bg-muted transition-colors"
              title={tx('Download')}
              aria-label={tx('Download asset')}
            >
              <Download className="w-4 h-4" />
            </button>
          </div>
          <button aria-label={tx('More options')} className="p-2.5 rounded hover:bg-muted transition-colors">
            <MoreHorizontal className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  )
})

const AssetListRow = memo(function AssetListRow({
  asset,
  isSelected,
  onToggleSelect,
}: {
  asset: Asset
  isSelected: boolean
  onToggleSelect: (id: number) => void
}) {
  return (
    <tr className="hover:bg-muted/30 transition-colors">
      <td className="p-4">
        <input
          type="checkbox"
          checked={isSelected}
          onChange={() => onToggleSelect(asset.id)}
          className="rounded"
        />
      </td>
      <td className="p-4">
        <div className="flex items-center gap-3">
          <AssetMedia asset={asset} className="w-12 h-12 shrink-0 rounded object-cover bg-muted" />
          <div>
            <p className="font-medium text-sm">{asset.name}</p>
            <p className="text-xs text-muted-foreground">
              {asset.campaigns.length > 0
                ? tx('{{count}} campaigns', { count: asset.campaigns.length })
                : tx('Not assigned')}
            </p>
          </div>
        </div>
      </td>
      <td className="p-4">
        <div className="flex items-center gap-2 text-sm">
          <TypeIcon type={asset.type} />
          <span className="capitalize">{tx(asset.type)}</span>
        </div>
      </td>
      <td className="p-4"><StatusBadge status={asset.status} /></td>
      <td className="p-4 text-end font-medium">
        {formatCompactNumber(asset.impressions)}
      </td>
      <td className="p-4 text-end font-medium">{formatPercent(asset.ctr)}</td>
      <td className="p-4">
        <div className="flex items-center justify-center gap-2">
          <div className="w-16 h-1.5 bg-muted rounded-full overflow-hidden">
            <div
              className={cn('h-full rounded-full', getFatigueColor(asset.fatigueScore).split(' ')[1])}
              style={{ width: `${asset.fatigueScore}%` }}
            />
          </div>
          <span className={cn('text-sm font-medium', getFatigueColor(asset.fatigueScore).split(' ')[0])}>
            {asset.fatigueScore}%
          </span>
        </div>
      </td>
      <td className="p-4 text-end">
        <button aria-label={tx('More options')} className="p-2 rounded hover:bg-muted transition-colors">
          <MoreHorizontal className="w-4 h-4" />
        </button>
      </td>
    </tr>
  )
})

export function Assets() {
  const { t } = useTranslation()
  const [searchQuery, setSearchQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState<string>('all')
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [viewMode, setViewMode] = useState<ViewMode>('grid')
  const [selectedAssets, setSelectedAssets] = useState<number[]>([])

  const fileInputRef = useRef<HTMLInputElement>(null)
  const [previewAsset, setPreviewAsset] = useState<Asset | null>(null)

  // Fetch assets from API
  const { data: assetsData, isLoading, isError } = useAssets()
  const bulkDelete = useBulkDeleteAssets()
  const bulkTag = useBulkTagAssets()
  const uploadAsset = useUploadAsset()

  // Handle file upload
  const handleUpload = async (file: File) => {
    try {
      await uploadAsset.mutateAsync({ file })
    } catch {
      toast({ title: tx('File not uploaded'), description: tx('Try again.'), variant: 'destructive' })
    }
  }

  // Handle bulk download
  const handleBulkDownload = () => {
    const selectedItems = assets.filter((a) => selectedAssets.includes(a.id))
    selectedItems.forEach((asset) => downloadAsset(asset))
  }

  const handlePreview = useCallback((asset: Asset) => setPreviewAsset(asset), [])

  // Transform API data into view-layer Asset shape
  const assets = useMemo((): Asset[] => {
    if (!assetsData?.items || assetsData.items.length === 0) return []
    return (assetsData.items as unknown as Array<Record<string, unknown>>).map((a) => ({
      id: Number(a.id) || 0,
      name: String(a.name || a.filename || ''),
      type: String(a.type || a.asset_type || 'image') as Asset['type'],
      status: String(a.status || 'active') as Asset['status'],
      fileUrl: String(a.file_url || ''),
      thumbnailUrl: a.thumbnail_url ? String(a.thumbnail_url) : undefined,
      impressions: Number(a.impressions) || 0,
      ctr: Number(a.ctr) || 0,
      fatigueScore: Number(a.fatigue_score || a.fatigueScore) || 0,
      campaigns: (a.campaigns || []) as string[],
      createdAt: String(a.created_at || a.createdAt || new Date().toISOString()),
      dimensions: a.dimensions ? String(a.dimensions) : (a.width && a.height ? `${a.width}x${a.height}` : undefined),
      duration: a.duration != null ? String(a.duration) : undefined,
    }))
  }, [assetsData])

  // Handle bulk delete
  const handleBulkDelete = async () => {
    if (!confirm(tx('Delete {{count}} selected assets?', { count: selectedAssets.length }))) return
    try {
      await bulkDelete.mutateAsync(selectedAssets.map(String))
      setSelectedAssets([])
    } catch {
      toast({ title: tx('Some assets were not deleted'), description: tx('Try again.'), variant: 'destructive' })
    }
  }

  const handleBulkTag = async () => {
    const tag = prompt(tx('Enter tag for {{count}} selected assets:', { count: selectedAssets.length }))?.trim()
    if (!tag) return
    try {
      await bulkTag.mutateAsync({ ids: selectedAssets.map(String), tag })
      setSelectedAssets([])
    } catch {
      toast({ title: tx('Some assets were not tagged'), description: tx('Try again.'), variant: 'destructive' })
    }
  }

  const filteredAssets = assets.filter((asset) => {
    if (searchQuery && !asset.name.toLowerCase().includes(searchQuery.toLowerCase())) {
      return false
    }
    if (typeFilter !== 'all' && asset.type !== typeFilter) {
      return false
    }
    if (statusFilter !== 'all' && asset.status !== statusFilter) {
      return false
    }
    return true
  })

  const handleToggleSelect = useCallback((id: number) => {
    setSelectedAssets((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    )
  }, [])

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{t('assets.title')}</h1>
          <p className="text-muted-foreground">{t('assets.subtitle')}</p>
        </div>

        <button
          onClick={() => fileInputRef.current?.click()}
          disabled={uploadAsset.isPending}
          className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50"
        >
          {uploadAsset.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
          <span>{t('assets.uploadAsset')}</span>
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,video/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) handleUpload(file)
            e.target.value = ''
          }}
        />
      </div>

      {/* Filters & Controls */}
      <div className="flex flex-col md:flex-row gap-4">
        <div className="relative flex-1">
          <Search className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            type="text"
            placeholder={t('assets.searchAssets')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full ps-10 pe-4 py-2 rounded-lg border bg-background focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
        </div>

        <div className="flex gap-3">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-4 py-2 rounded-lg border bg-background focus:outline-none focus:ring-2 focus:ring-primary/20"
          >
            <option value="all">{t('assets.allTypes')}</option>
            <option value="image">{t('assets.images')}</option>
            <option value="video">{t('assets.videos')}</option>
            <option value="copy">{t('assets.copy')}</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-4 py-2 rounded-lg border bg-background focus:outline-none focus:ring-2 focus:ring-primary/20"
          >
            <option value="all">{t('assets.allStatuses')}</option>
            <option value="active">{t('assets.status.active')}</option>
            <option value="paused">{t('assets.status.paused')}</option>
            <option value="fatigued">{t('assets.status.fatigued')}</option>
            <option value="draft">{t('assets.status.draft')}</option>
          </select>

          <div className="flex rounded-lg border overflow-hidden">
            <button
              onClick={() => setViewMode('grid')}
              aria-label={tx('Grid view')}
              className={cn(
                'p-2 transition-colors',
                viewMode === 'grid' ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'
              )}
            >
              <Grid className="w-4 h-4" />
            </button>
            <button
              onClick={() => setViewMode('list')}
              aria-label={tx('List view')}
              className={cn(
                'p-2 transition-colors',
                viewMode === 'list' ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'
              )}
            >
              <List className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Loading State */}
      {isLoading && (
        <div className="flex flex-col items-center justify-center py-16">
          <Loader2 className="w-8 h-8 animate-spin text-primary mb-4" />
          <p className="text-muted-foreground">{tx('Loading assets...')}</p>
        </div>
      )}

      {isError && <LoadError what={tx('Assets')} />}

      {/* Empty State (no assets from API) */}
      {!isLoading && !isError && assets.length === 0 && (
        <div className="text-center py-16 rounded-xl border bg-card">
          <ImageIcon className="w-16 h-16 mx-auto text-muted-foreground mb-4" />
          <h2 className="text-lg font-semibold mb-2">{tx('No assets yet')}</h2>
          <p className="text-muted-foreground mb-6 max-w-md mx-auto">
            {tx('Upload your first creative asset to start tracking performance and fatigue scores across campaigns.')}
          </p>
          <button
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            <Upload className="w-4 h-4" />
            <span>{t('assets.uploadAsset')}</span>
          </button>
        </div>
      )}

      {/* Bulk Actions */}
      {selectedAssets.length > 0 && (
        <div className="flex items-center gap-4 p-3 rounded-lg bg-primary/10 border border-primary/20">
          <span className="text-sm font-medium">
            {selectedAssets.length} {t('assets.selected')}
          </span>
          <div className="flex gap-2">
            <button
              onClick={handleBulkTag}
              disabled={bulkTag.isPending}
              className="flex items-center gap-1 px-3 py-1.5 rounded-md bg-background border hover:bg-muted transition-colors text-sm"
            >
              <Tag className="w-4 h-4" />
              {t('assets.addTags')}
            </button>
            <button
              onClick={handleBulkDownload}
              className="flex items-center gap-1 px-3 py-1.5 rounded-md bg-background border hover:bg-muted transition-colors text-sm"
            >
              <Download className="w-4 h-4" />
              {t('assets.actions.download')}
            </button>
            <button
              onClick={handleBulkDelete}
              disabled={bulkDelete.isPending}
              className="flex items-center gap-1 px-3 py-1.5 rounded-md bg-red-500/10 text-red-500 hover:bg-red-500/20 transition-colors text-sm disabled:opacity-50"
            >
              {bulkDelete.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
              {t('assets.actions.delete')}
            </button>
          </div>
        </div>
      )}

      {/* Asset Grid / List */}
      {!isLoading && assets.length > 0 && viewMode === 'grid' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filteredAssets.map((asset) => (
            <AssetGridCard
              key={asset.id}
              asset={asset}
              isSelected={selectedAssets.includes(asset.id)}
              onToggleSelect={handleToggleSelect}
              onPreview={handlePreview}
              fatigueLabel={t('assets.fatigueScore')}
            />
          ))}
        </div>
      )}

      {/* List View */}
      {!isLoading && assets.length > 0 && viewMode === 'list' && (
        <div className="rounded-xl border bg-card overflow-hidden">
          <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-muted/50 border-b">
              <tr>
                <th scope="col" className="p-4 text-start">
                  <input
                    type="checkbox"
                    onChange={() => {
                      if (selectedAssets.length === filteredAssets.length) {
                        setSelectedAssets([])
                      } else {
                        setSelectedAssets(filteredAssets.map((a) => a.id))
                      }
                    }}
                    checked={selectedAssets.length === filteredAssets.length && filteredAssets.length > 0}
                    className="rounded"
                  />
                </th>
                <th scope="col" className="p-4 text-start text-sm font-medium">{t('assets.name')}</th>
                <th scope="col" className="p-4 text-start text-sm font-medium">{t('assets.type')}</th>
                <th scope="col" className="p-4 text-start text-sm font-medium">{t('assets.statusLabel')}</th>
                <th scope="col" className="p-4 text-end text-sm font-medium">{t('assets.impressions')}</th>
                <th scope="col" className="p-4 text-end text-sm font-medium">{tx('CTR')}</th>
                <th scope="col" className="p-4 text-center text-sm font-medium">{t('assets.fatigueScore')}</th>
                <th scope="col" className="p-4 text-end text-sm font-medium">{t('assets.actionsLabel')}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filteredAssets.map((asset) => (
                <AssetListRow
                  key={asset.id}
                  asset={asset}
                  isSelected={selectedAssets.includes(asset.id)}
                  onToggleSelect={handleToggleSelect}
                />
              ))}
            </tbody>
          </table>
          </div>
        </div>
      )}

      {/* No search results (assets exist but filter yields nothing) */}
      {!isLoading && assets.length > 0 && filteredAssets.length === 0 && (
        <div className="text-center py-12">
          <ImageIcon className="w-12 h-12 mx-auto text-muted-foreground mb-4" />
          <p className="text-muted-foreground">{t('assets.noResults')}</p>
        </div>
      )}

      <AssetPreviewDialog asset={previewAsset} onClose={() => setPreviewAsset(null)} />
    </div>
  )
}

export default Assets
