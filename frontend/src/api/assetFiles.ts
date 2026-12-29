/**
 * Files behind assets.
 *
 * An uploaded file is private to its tenant: it needs the access token, which
 * an <img> or a plain link cannot send. So it is fetched here and handed to the
 * page as a local URL. Assets with an external link are loaded from there.
 */

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiClient } from './client'

const STORED_FILE_PREFIX = '/uploads/assets/'

/** True when Stratum holds the file, rather than an external host. */
export const isStoredFile = (url: string) => url.startsWith(STORED_FILE_PREFIX)

export async function fetchAssetFile(id: number): Promise<Blob> {
  const response = await apiClient.get<Blob>(`/assets/${id}/file`, {
    responseType: 'blob',
    timeout: 120_000,
  })
  return response.data
}

/** A local URL for an asset's stored file, released when no longer shown. */
export function useAssetFile(id: number, enabled: boolean) {
  const { data: blob, isError } = useQuery({
    // Not under ['assets']: refreshing the list must not download files again.
    queryKey: ['asset-file', id],
    queryFn: () => fetchAssetFile(id),
    enabled,
    staleTime: Infinity,
  })
  const [src, setSrc] = useState<string>()

  useEffect(() => {
    if (!enabled || !blob) return
    // An SVG can carry scripts, and a blob: URL opened in a new tab would run
    // them as this site. Browsers do not open data: URLs that way.
    if (blob.type.startsWith('image/svg')) {
      const reader = new FileReader()
      reader.onload = () => setSrc(String(reader.result))
      reader.readAsDataURL(blob)
      return () => {
        reader.onload = null
        setSrc(undefined)
      }
    }
    const url = URL.createObjectURL(blob)
    setSrc(url)
    return () => {
      URL.revokeObjectURL(url)
      setSrc(undefined)
    }
  }, [blob, enabled])

  return { src, isError }
}
