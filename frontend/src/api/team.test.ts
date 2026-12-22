/**
 * teamApi.list reads every page of GET /users (it returns 200 at most per
 * page), so large workspaces do not silently lose members.
 */
import { describe, expect, it, vi } from 'vitest'

const get = vi.fn()
vi.mock('./client', () => ({ apiClient: { get: (...a: unknown[]) => get(...a) } }))

import { teamApi } from './team'

const users = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({ id: from + i }))

describe('teamApi.list', () => {
  it('pages until a short page', async () => {
    get
      .mockResolvedValueOnce({ data: { data: users(1, 200) } })
      .mockResolvedValueOnce({ data: { data: users(201, 3) } })

    const all = await teamApi.list()

    expect(all).toHaveLength(203)
    expect(get).toHaveBeenNthCalledWith(1, '/users', { params: { skip: 0, limit: 200 } })
    expect(get).toHaveBeenNthCalledWith(2, '/users', { params: { skip: 200, limit: 200 } })
  })
})
