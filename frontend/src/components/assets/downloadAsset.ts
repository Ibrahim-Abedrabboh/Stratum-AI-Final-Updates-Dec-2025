import { fetchAssetFile, isStoredFile } from '@/api/assetFiles'
import { toast } from '@/components/ui/use-toast'
import i18n from '@/i18n'
import type { AssetMediaItem } from './AssetMedia'

function clickLink(href: string, download: string, newTab: boolean) {
  const link = document.createElement('a')
  link.href = href
  link.download = download
  if (newTab) {
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
  }
  document.body.appendChild(link)
  link.click()
  link.remove()
}

/** Save an asset's file; says so when it could not be fetched. */
export async function downloadAsset(asset: AssetMediaItem): Promise<void> {
  if (!asset.fileUrl) return
  if (!isStoredFile(asset.fileUrl)) {
    clickLink(asset.fileUrl, asset.name, true)
    return
  }
  try {
    const file = await fetchAssetFile(asset.id)
    // A neutral type, so an uploaded HTML file is saved and never opened as a page.
    const url = URL.createObjectURL(new Blob([file], { type: 'application/octet-stream' }))
    const extension = asset.fileUrl.slice(asset.fileUrl.lastIndexOf('.'))
    const name = asset.name.toLowerCase().endsWith(extension.toLowerCase())
      ? asset.name
      : `${asset.name}${extension}`
    clickLink(url, name, false)
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  } catch {
    toast({ title: i18n.t('assets.downloadFailed'), variant: 'destructive' })
  }
}
