import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The widget with a keyboard or a screen reader, rendered for real: Tab stays
 * inside the open dialog, focus follows the patient from step to step, results
 * have headings, each card's buttons say whose they are, and small gray text
 * is dark enough to read.
 */

type WidgetApi = { open: () => void; shadow: ShadowRoot }

const PROVIDERS = ['Dr. Smith', 'Dr. Jones'].map((name, i) => ({
  id: `p${i + 1}`,
  name,
  bio_link: 'https://bio.example/dr',
  category_ids: [],
  booking_mode: 'default',
  phone_mode: 'default',
  self_schedule_mode: 'default',
}))

const LOCATIONS = [
  { id: 'towson', name: 'Towson' },
  { id: 'rosedale', name: 'Rosedale' },
]

let pm: WidgetApi

async function load(config: Record<string, unknown> = {}) {
  vi.resetModules()
  delete (window as unknown as Record<string, unknown>).__pmWidgetBooted
  document.body.innerHTML =
    '<a id="page-link" href="#x">Page link</a><script data-widget-id="w1" src="https://widget.test/widget.js"></script>'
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
          greeting_text: 'Find a specialist',
          disclaimer_text: 'Used only to match you.',
          privacy_url: 'https://privacy.example/',
          ...config,
        },
        providers: PROVIDERS,
        offerings: PROVIDERS.map((p) => ({ id: `o-${p.id}`, provider_id: p.id, case_type_id: 'knee', location_ids: ['towson', 'rosedale'], constraints: {} })),
        providerLocations: PROVIDERS.flatMap((p) =>
          LOCATIONS.map((l) => ({ provider_id: p.id, location_id: l.id, booking_link: `https://book.example/${p.id}/${l.id}`, phone: '4105550100' })),
        ),
        caseTypes: [{ id: 'knee', name: 'Knee' }],
        categories: [],
        locations: LOCATIONS,
        constraints: [],
        questions: [
          { id: 'q1', question_text: 'What hurts?', question_type: 'entry', order_rank: 0, required: true },
          { id: 'q2', question_text: 'Which location?', question_type: 'location', order_rank: 1, required: true },
        ],
      }),
    })),
  )
  await import('../../widget/src/widget.js')
  await vi.advanceTimersByTimeAsync(0)
  pm = (window as unknown as { _ProviderRoute: WidgetApi })._ProviderRoute
}

const find = <T extends HTMLElement = HTMLElement>(selector: string) => pm.shadow.querySelector<T>(selector)
const all = (selector: string) => Array.from(pm.shadow.querySelectorAll<HTMLElement>(selector))
const focused = () => pm.shadow.activeElement as HTMLElement | null

/** Presses a key wherever focus is; returns whether the widget took it over. */
function press(key: string, shiftKey = false) {
  const target = focused() ?? document.activeElement ?? document.body
  const event = new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, composed: true, cancelable: true })
  target.dispatchEvent(event)
  return event.defaultPrevented
}

/** Presses a button the way a keyboard does: focus on it first. */
function activate(el: HTMLElement) {
  el.focus()
  el.click()
}

async function answerToResults() {
  activate(find('.pm-option')!)
  await vi.advanceTimersByTimeAsync(300)
  find<HTMLSelectElement>('.pm-select')!.value = 'no-preference'
  activate(find('.pm-next-btn')!)
  await vi.advanceTimersByTimeAsync(300)
}

beforeEach(() => {
  window.sessionStorage.clear()
  window.matchMedia = vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })) as never
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  // Lets the dialog's document listener notice its dialog is gone.
  document.body.innerHTML = ''
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }))
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Tab in the open dialog', () => {
  it('wraps from the last control to the first, and back', async () => {
    await load()
    pm.open()
    const last = find('.pm-disclaimer a')!
    last.focus()
    expect(press('Tab')).toBe(true)
    expect(focused()).toBe(find('.pm-close'))
    expect(press('Tab', true)).toBe(true)
    expect(focused()).toBe(last)
  })

  it('does not slip out backwards from the dialog itself, where focus starts', async () => {
    await load()
    pm.open()
    expect(focused()).toBe(find('.pm-chat'))
    expect(press('Tab', true)).toBe(true)
    expect(focused()).toBe(find('.pm-disclaimer a'))
  })

  it('leaves the browser to move between controls in the middle', async () => {
    await load()
    pm.open()
    find('.pm-close')!.focus()
    expect(press('Tab')).toBe(false)
  })

  it('leaves someone who has moved to the page alone', async () => {
    await load()
    pm.open()
    document.getElementById('page-link')!.focus()
    expect(press('Tab')).toBe(false)
    expect(press('Escape')).toBe(false)
    expect(find('.pm-chat')).not.toBeNull()
  })

  it('stops once the dialog closes, and Escape works even while focus is between steps', async () => {
    await load()
    pm.open()
    activate(find('.pm-option')!)
    expect(focused()).toBeNull()
    press('Escape')
    expect(find('.pm-chat')).toBeNull()
    expect(focused()).toBe(find('.pm-btn'))
    expect(press('Tab')).toBe(false)
  })

  it('never traps Tab in an inline widget, which is part of the page', async () => {
    await load({ embed_mode: 'inline' })
    find('.pm-disclaimer a')!.focus()
    expect(press('Tab')).toBe(false)
  })
})

describe('focus from step to step', () => {
  it('lands on each new question, then on the top of the results', async () => {
    await load()
    pm.open()
    activate(find('.pm-option')!)
    await vi.advanceTimersByTimeAsync(300)
    expect(focused()?.textContent).toBe('Which location?')

    find<HTMLSelectElement>('.pm-select')!.value = 'no-preference'
    activate(find('.pm-next-btn')!)
    await vi.advanceTimersByTimeAsync(300)
    expect(focused()?.textContent).toBe('What you told us')
  })

  it('is not taken from the page when an inline widget loads', async () => {
    await load({ embed_mode: 'inline' })
    expect(find('.pm-option')).not.toBeNull()
    expect(focused()).toBeNull()
  })

  it('goes into a list of locations and back to the button that opened it', async () => {
    await load({ default_booking_mode: 'advanced' })
    pm.open()
    await answerToResults()
    const trigger = find('button.pm-book')!
    activate(trigger)
    expect(focused()?.textContent).toBe('Towson')
    const group = focused()!.closest('[role="group"]')!
    expect(group.getAttribute('aria-label')).toBe('Book at...')
    activate(group.querySelector<HTMLElement>('.pm-back-link')!)
    expect(focused()).toBe(trigger)
  })
})

describe('what a screen reader is told', () => {
  it('gives the results headings, down to each provider', async () => {
    await load()
    pm.open()
    await answerToResults()
    const headings = all('[role="heading"]').map((h) => [h.getAttribute('aria-level'), h.textContent])
    expect(headings.slice(0, 3)).toEqual([
      ['2', 'Find a specialist'],
      ['3', 'What you told us'],
      ['3', 'Knee Specialists'],
    ])
    expect(headings.slice(3).sort()).toEqual([
      ['4', 'Dr. Jones'],
      ['4', 'Dr. Smith'],
    ])
  })

  it('says whose button each one is, starting with the words on it', async () => {
    await load()
    pm.open()
    await answerToResults()
    const card = all('.pm-card').find((c) => c.textContent!.includes('Dr. Smith'))!
    const visible = Array.from(card.querySelectorAll('.pm-view-profile,a.pm-book,a.pm-call'))
    expect(visible.map((b) => b.getAttribute('aria-label'))).toEqual([
      'View Profile, Dr. Smith',
      'Book Now, Dr. Smith',
      'Call Office, Dr. Smith',
    ])
    expect(card.querySelector('a.pm-book')!.textContent).toBe('Book Now')
  })
})

describe('small gray text', () => {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const contrast = (a: string, b: string) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return (hi + 0.05) / (lo + 0.05)
  }

  // Each with the darkest background it is shown on.
  it.each([
    ['pm-disclaimer', '#ffffff'],
    ['pm-loc-pill', '#f1f5f9'],
    ['pm-slide-label', '#f8fafc'],
    ['pm-back-link', '#f8fafc'],
  ])('.%s meets 4.5:1', async (name, background) => {
    await load()
    const css = find('style')!.textContent!
    const rule = css.match(new RegExp(`\\.${name}\\{([^}]*)\\}`))![1]
    const color = rule.match(/(?:^|;)color:(#[0-9a-f]{6})/)![1]
    expect(contrast(color, background)).toBeGreaterThanOrEqual(4.5)
  })
})
