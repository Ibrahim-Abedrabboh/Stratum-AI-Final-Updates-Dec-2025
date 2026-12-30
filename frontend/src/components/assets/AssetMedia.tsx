import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FileText, Image as ImageIcon, Loader2, Video } from 'lucide-react'
import { isStoredFile, useAssetFile } from '@/api/assetFiles'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { tx } from '@/i18n/tx'

export interface AssetMediaItem {
  id: number
  name: string
  type: string
  fileUrl: string
  /** A separate, external thumbnail, when the asset has one. */
  thumbnailUrl?: string
}

interface AssetMediaProps {
  asset: AssetMediaItem
  /** Show the asset itself (large image, playable video), not a thumbnail. */
  full?: boolean
  className?: string
}

/** An asset's picture or video, or an icon when there is nothing to show. */
export function AssetMedia({ asset, full = false, className }: AssetMediaProps) {
  const { t } = useTranslation()
  const [failedSrc, setFailedSrc] = useState<string>()

  const showThumbnail = !full && !!asset.thumbnailUrl && !isStoredFile(asset.thumbnailUrl)
  const isImage = showThumbnail || asset.type === 'image'
  // A video is only downloaded when someone opens it.
  const isVideo = !isImage && full && asset.type === 'video'
  const stored = !showThumbnail && isStoredFile(asset.fileUrl)

  const file = useAssetFile(asset.id, stored && (isImage || isVideo))
  const src = stored ? file.src : showThumbnail ? asset.thumbnailUrl : asset.fileUrl
  const failed = (stored && file.isError) || (!!src && src === failedSrc)

  if ((isImage || isVideo) && !failed) {
    if (!src) {
      return (
        <div
          role="status"
          aria-label={t('common.loading')}
          className={cn('flex items-center justify-center text-muted-foreground', className)}
        >
          <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
        </div>
      )
    }
    const onError = () => setFailedSrc(src)
    return isImage ? (
      <img src={src} alt={asset.name} className={className} loading="lazy" onError={onError} />
    ) : (
      <video src={src} aria-label={asset.name} className={className} controls onError={onError} />
    )
  }

  const Icon = asset.type === 'image' ? ImageIcon : asset.type === 'video' ? Video : FileText
  const message = failed ? t('assets.previewFailed') : full ? t('assets.previewUnavailable') : null
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-2 text-muted-foreground',
        className
      )}
      role={message ? undefined : 'img'}
      aria-label={message ? undefined : asset.name}
      title={tx(message) ?? undefined}
    >
      <Icon className={full ? 'w-10 h-10' : 'w-6 h-6'} aria-hidden="true" />
      {message && <p className={full ? 'text-sm' : 'sr-only'}>{tx(message)}</p>}
    </div>
  )
}

export function AssetPreviewDialog({
  asset,
  onClose,
}: {
  asset: AssetMediaItem | null
  onClose: () => void
}) {
  return (
    <Dialog open={!!asset} onOpenChange={(open) => !open && onClose()}>
      {asset && (
        <DialogContent className="max-w-3xl" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle className="truncate pe-8">{asset.name}</DialogTitle>
          </DialogHeader>
          <AssetMedia asset={asset} full className="mx-auto min-h-40 max-h-[70vh] max-w-full" />
        </DialogContent>
      )}
    </Dialog>
  )
}
