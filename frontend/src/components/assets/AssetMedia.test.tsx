import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import '@/i18n'
import { AssetMedia, AssetPreviewDialog, type AssetMediaItem } from './AssetMedia'
import { downloadAsset } from './downloadAsset'

const get = vi.hoisted(() => vi.fn())
const toast = vi.hoisted(() => vi.fn())
const createUrl = vi.fn((_: Blob) => 'blob:local')
const revokeUrl = vi.fn()
vi.mock('@/api/client', () => ({ apiClient: { get } }))
vi.mock('@/components/ui/use-toast', () => ({ toast }))

const stored: AssetMediaItem = {
  id: 5,
  name: 'hero.png',
  type: 'image',
  fileUrl: '/uploads/assets/7/abc.png',
}
const show = (ui: React.ReactElement) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {ui}
    </QueryClientProvider>
  )

beforeEach(() => {
  get.mockReset().mockResolvedValue({ data: new Blob(['x'], { type: 'image/png' }) })
  toast.mockReset()
  createUrl.mockClear()
  revokeUrl.mockClear()
  URL.createObjectURL = createUrl as typeof URL.createObjectURL
  URL.revokeObjectURL = revokeUrl
})
afterEach(() => vi.restoreAllMocks())

describe('AssetMedia', () => {
  it('fetches an uploaded image with the signed-in client and releases it', async () => {
    const { unmount } = show(<AssetMedia asset={stored} />)
    expect(await screen.findByRole('img', { name: 'hero.png' })).toHaveAttribute(
      'src',
      'blob:local'
    )
    expect(get).toHaveBeenCalledWith(
      '/assets/5/file',
      expect.objectContaining({ responseType: 'blob' })
    )
    unmount()
    expect(revokeUrl).toHaveBeenCalledWith('blob:local')
  })

  it('never gives an SVG a blob: URL, which could run its scripts', async () => {
    get.mockResolvedValue({ data: new Blob(['<svg/>'], { type: 'image/svg+xml' }) })
    show(<AssetMedia asset={{ ...stored, fileUrl: '/uploads/assets/7/a.svg' }} />)
    const img = await screen.findByRole('img', { name: 'hero.png' })
    expect(img.getAttribute('src')).toMatch(/^data:image\/svg\+xml/)
    expect(createUrl).not.toHaveBeenCalled()
  })

  it('loads an external image from its own address', () => {
    show(<AssetMedia asset={{ ...stored, fileUrl: 'https://cdn.example.com/a.png' }} />)
    expect(screen.getByRole('img')).toHaveAttribute('src', 'https://cdn.example.com/a.png')
    expect(get).not.toHaveBeenCalled()
  })

  it('says so when the image cannot be loaded', async () => {
    get.mockRejectedValue(new Error('404'))
    show(<AssetMedia asset={stored} />)
    expect(await screen.findByText('The preview could not be loaded.')).toBeInTheDocument()
  })

  it('says so when the image is broken', async () => {
    show(<AssetMedia asset={stored} />)
    fireEvent.error(await screen.findByRole('img', { name: 'hero.png' }))
    expect(screen.getByText('The preview could not be loaded.')).toBeInTheDocument()
  })

  it('downloads a video only once it is opened', async () => {
    const video = { ...stored, name: 'clip.mp4', type: 'video', fileUrl: '/uploads/assets/7/a.mp4' }
    const { unmount } = show(<AssetMedia asset={video} />)
    expect(get).not.toHaveBeenCalled()
    unmount()
    show(<AssetPreviewDialog asset={video} onClose={vi.fn()} />)
    await waitFor(() =>
      expect(document.querySelector('video')).toHaveAttribute('src', 'blob:local')
    )
  })

  it('offers no preview for HTML files', () => {
    const page = { ...stored, type: 'html5', fileUrl: '/uploads/assets/7/a.html' }
    show(<AssetPreviewDialog asset={page} onClose={vi.fn()} />)
    expect(screen.getByText(/No preview for this type of file/)).toBeInTheDocument()
    expect(get).not.toHaveBeenCalled()
  })
})

describe('downloadAsset', () => {
  it('saves an uploaded file under its name, never opening it', async () => {
    const clicked: HTMLAnchorElement[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      clicked.push(this)
    })
    get.mockResolvedValue({ data: new Blob(['<script/>'], { type: 'text/html' }) })
    await downloadAsset({ ...stored, name: 'Landing', fileUrl: '/uploads/assets/7/a.html' })
    expect(clicked[0].download).toBe('Landing.html')
    expect(clicked[0].target).toBe('')
    const blob = createUrl.mock.calls[0][0]
    expect(blob.type).toBe('application/octet-stream')
  })

  it('reports a failed download', async () => {
    get.mockRejectedValue(new Error('500'))
    await downloadAsset(stored)
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' }))
  })
})
