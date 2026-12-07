import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The floating button can be shrunk to a circle, but only on pages that opt in
 * with data-providerroute-shrink, and only until the next page load. The open
 * delay is sat through on the first page of a visit and not again.
 */

type WidgetApi = { open: () => void; shadow: ShadowRoot }

const SHRINK_PAGE = '<div data-providerroute-shrink></div>'

/** Each call stands in for a fresh page load in the same tab. */
async function loadPage(markup = '', config: Record<string, unknown> = {}): Promise<WidgetApi> {
  vi.resetModules()
  delete (window as unknown as Record<string, unknown>).__pmWidgetBooted
  document.body.innerHTML = markup + '<script data-widget-id="w1" src="https://widget.test/widget.js"></script>'
  vi.stubGlobal('SUPABASE_URL', 'https://unit.supabase.co')
  vi.stubGlobal('SUPABASE_ANON_KEY', 'anon')
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: true,
      json: async () => ({
        config: {
          allowed_domains: ['localhost'],
          embed_mode: 'floating',
          primary_color: '#4F46E5',
          button_text: 'Match with a specialist',
          ...config,
        },
        offerings: [],
        questions: [],
        case_types: [],
        locations: [],
        providers: [],
      }),
    })),
  )
  await import('../../widget/src/widget.js')
  await vi.advanceTimersByTimeAsync(0)
  return (window as unknown as { _ProviderRoute: WidgetApi })._ProviderRoute
}

const find = (pm: WidgetApi, selector: string) => pm.shadow.querySelector<HTMLButtonElement>(selector)

beforeEach(() => {
  window.sessionStorage.clear()
  window.matchMedia = vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })) as never
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('shrinking the floating button', () => {
  it('offers no arrow on a page that has not opted in', async () => {
    const pm = await loadPage()
    expect(find(pm, '.pm-btn')).not.toBeNull()
    expect(find(pm, '.pm-shrink')).toBeNull()
  })

  it('turns into a named circle with no words when the arrow is pressed', async () => {
    const pm = await loadPage(SHRINK_PAGE)
    find(pm, '.pm-shrink')!.click()

    const circle = find(pm, '.pm-btn-circle')!
    expect(circle.textContent).toBe('')
    expect(circle.querySelector('svg')).not.toBeNull()
    expect(circle.getAttribute('aria-label')).toBe('Match with a specialist')
    expect(pm.shadow.querySelectorAll('.pm-btn')).toHaveLength(1)
    expect(find(pm, '.pm-shrink')).toBeNull()
  })

  it('keeps the configured icon in the circle', async () => {
    const pm = await loadPage(SHRINK_PAGE, { button_icon_type: 'emoji', button_icon_value: '👋' })
    find(pm, '.pm-shrink')!.click()
    expect(find(pm, '.pm-btn-circle')!.textContent).toContain('👋')
  })

  it('opens the chat from the circle and is still a circle after closing', async () => {
    const pm = await loadPage(SHRINK_PAGE)
    find(pm, '.pm-shrink')!.click()
    find(pm, '.pm-btn-circle')!.click()
    expect(pm.shadow.getElementById('pm-chat')).not.toBeNull()

    find(pm, '.pm-close')!.click()
    expect(find(pm, '.pm-btn-circle')).not.toBeNull()
  })

  it('leaves no stray arrow behind when the site opens the chat itself', async () => {
    const pm = await loadPage(SHRINK_PAGE)
    pm.open()
    expect(pm.shadow.getElementById('pm-chat')).not.toBeNull()
    expect(find(pm, '.pm-launcher')).toBeNull()
    expect(find(pm, '.pm-shrink')).toBeNull()
  })

  it('is full size again on the next page load', async () => {
    const first = await loadPage(SHRINK_PAGE)
    find(first, '.pm-shrink')!.click()

    const next = await loadPage(SHRINK_PAGE)
    expect(find(next, '.pm-btn-circle')).toBeNull()
    expect(find(next, '.pm-btn')!.textContent).toContain('Match with a specialist')
  })
})

describe('open delay across pages', () => {
  const delayed = { open_delay_enabled: true, open_delay_seconds: 30 }

  it('waits on the first page of a visit', async () => {
    const pm = await loadPage('', delayed)
    expect(find(pm, '.pm-btn')).toBeNull()
    vi.advanceTimersByTime(30_000)
    expect(find(pm, '.pm-btn')).not.toBeNull()
  })

  it('shows the button at once on later pages, even if the first was left early', async () => {
    await loadPage('', delayed)
    vi.clearAllTimers()
    const next = await loadPage('', delayed)
    expect(find(next, '.pm-btn')).not.toBeNull()
  })

  it('still waits, rather than breaking, when storage is blocked', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    const pm = await loadPage('', delayed)
    expect(find(pm, '.pm-btn')).toBeNull()
    vi.advanceTimersByTime(30_000)
    expect(find(pm, '.pm-btn')).not.toBeNull()
  })
})
