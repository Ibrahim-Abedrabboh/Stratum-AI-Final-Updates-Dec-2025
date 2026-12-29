import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import '@/i18n'

// Shaped as the API sends it, so a renamed field shows up here.
const items = [
  { id: 1, name: 'hero.png', asset_type: 'image', file_url: '/uploads/assets/7/a.png', thumbnail_url: null },
  { id: 2, name: 'cdn.png', asset_type: 'image', file_url: 'https://cdn.example.com/b.png', thumbnail_url: null },
]
const mutation = { mutateAsync: vi.fn(), mutate: vi.fn(), isPending: false }
vi.mock('@/api/hooks', async (original) => ({
  ...(await original<object>()),
  useAssets: () => ({ data: { items }, isLoading: false, isError: false }),
  useUploadAsset: () => mutation,
}))
vi.mock('@/api/assetFiles', async (original) => ({
  ...(await original<object>()),
  useAssetFile: (id: number, enabled: boolean) => ({
    src: enabled ? `blob:asset-${id}` : undefined,
    isError: false,
  }),
}))

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Assets } from './Assets'

beforeEach(() => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Assets />
    </QueryClientProvider>
  )
})

describe('Assets page', () => {
  it('shows uploaded and external images', () => {
    expect(screen.getByRole('img', { name: 'hero.png' })).toHaveAttribute('src', 'blob:asset-1')
    expect(screen.getByRole('img', { name: 'cdn.png' })).toHaveAttribute(
      'src',
      'https://cdn.example.com/b.png'
    )
  })

  it('opens the preview', () => {
    fireEvent.click(screen.getAllByRole('button', { name: 'Preview asset' })[0])
    const dialog = screen.getByRole('dialog', { name: 'hero.png' })
    expect(within(dialog).getByRole('img')).toHaveAttribute('src', 'blob:asset-1')
  })

  it('offers a link to copy only for external files', () => {
    expect(screen.getAllByRole('button', { name: 'Copy link' })).toHaveLength(1)
  })
})
