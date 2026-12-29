/**
 * LearningHub Tests
 *
 * The hub used to show raw translation keys, and to list videos and articles
 * that did not exist. Its copy is real in both languages and its links resolve.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import i18n from '@/i18n'
import appSource from '@/App.tsx?raw'
import { getDocArticle } from '@/views/pages/resources/docs/registry'
import { JoyrideProvider } from './JoyrideWrapper'
import { LearningHub } from './LearningHub'

const CATEGORIES = ['gettingStarted', 'analytics', 'automation']
const RAW_KEY = /learningHub\.[\w.]+/g

const open = () =>
  render(
    <MemoryRouter>
      <JoyrideProvider>
        <LearningHub isOpen onClose={vi.fn()} />
      </JoyrideProvider>
    </MemoryRouter>
  )

const clickButton = (key: string) => {
  const name = i18n.t(key)
  fireEvent.click(screen.getByRole('button', { name: (label) => label.includes(name) }))
}

/** Calls visit on the category list, then on each opened category. */
const visitEveryView = (visit: () => void) => {
  visit()
  for (const category of CATEGORIES) {
    clickButton(`learningHub.categories.${category}`)
    visit()
    clickButton('learningHub.backToCategories')
  }
}

describe('LearningHub', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })

  it.each(['en', 'ar'])('shows no raw translation keys in %s', async (language) => {
    await i18n.changeLanguage(language)
    const { container } = open()
    const raw = new Set<string>()
    // innerHTML also covers placeholder and aria-label.
    visitEveryView(() => container.innerHTML.match(RAW_KEY)?.forEach((key) => raw.add(key)))
    expect([...raw]).toEqual([])
  })

  it('links every guide, and support, to a page that exists', () => {
    open()
    const hrefs = new Set<string>()
    visitEveryView(() =>
      screen.getAllByRole('link').forEach((a) => hrefs.add(a.getAttribute('href') ?? ''))
    )
    expect(hrefs).toContain('/contact')
    expect(hrefs.size).toBeGreaterThan(CATEGORIES.length)
    const broken = [...hrefs].filter((href) =>
      href.startsWith('/docs/')
        ? !getDocArticle(href.slice('/docs/'.length))
        : !appSource.includes(`path="${href}"`)
    )
    expect(broken).toEqual([])
  })

  it('says so when a search matches no guide', () => {
    open()
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'zzzz' } })
    expect(screen.getByText('No guides match your search.')).toBeInTheDocument()
  })
})
