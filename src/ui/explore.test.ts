import { parseHTML } from 'linkedom'
import { afterEach, expect, test, vi } from 'vitest'
import { Weather } from '../view/weather'
import { survey, type Survey } from './chart'
import { ExploreScreen } from './explore'

vi.mock('./chart', () => ({
  survey: vi.fn(),
  entryChart: (_: Survey, id: string, select: (id: string) => void) => {
    const entry = document.createElement('button')
    entry.className = 'entry'
    entry.setAttribute('aria-pressed', 'true')
    entry.onclick = () => select(id === 'beach' ? 'river-mouth' : 'beach')
    return entry
  },
}))
afterEach(() => vi.unstubAllGlobals())

function explore(others: boolean) {
  vi.stubGlobal('document', parseHTML('<body></body>').document)
  const home = { info: { id: 'waimea-bay', entries: [{ id: 'beach', name: 'Beach' }], sea: {} } } as Survey
  const actions = {
    player: () => ({ settings: {}, profile: {} } as import('../game/game').Game),
    choices: { entry: 'beach', activity: 'swim' as const, hour: 12, sea: 0, character: 'man' as const },
    weather: new Weather(), picture() {}, back() {}, changed: vi.fn(), travel: vi.fn(), enter: vi.fn(),
  }
  const screen = new ExploreScreen(home, actions, others)
  screen.open()
  const click = (selector: string) => screen.root.querySelector<HTMLButtonElement>(selector)!.click()
  return { screen, actions, click }
}

test('backing out of a change of entry leaves the current visit alone', () => {
  const { screen, actions, click } = explore(false)
  click('.entry')
  screen.close()
  expect(actions.choices.entry).toBe('beach')
  screen.open()
  click('.entry')
  click('.primary')
  expect(actions.choices.entry).toBe('river-mouth')
  expect(actions.enter).toHaveBeenCalledOnce()
})

test('a place cannot send the previous plan while its chart loads or after failure', async () => {
  const { screen, actions, click } = explore(true)
  vi.mocked(survey).mockRejectedValueOnce(Error()).mockResolvedValueOnce({
    info: { id: 'hanauma-bay', entries: [{ id: 'north-beach', name: 'North' }], sea: {} },
  } as Survey)
  click('.place')
  click('.primary')
  await vi.waitFor(() => expect(screen.root.querySelector('.explore-lost')).toBeTruthy())
  click('.primary')
  expect(actions.travel).not.toHaveBeenCalled()
  click('.place')
  await vi.waitFor(() => expect(screen.root.querySelector('.primary')?.textContent).toContain('North'))
  click('.primary')
  expect(actions.travel).toHaveBeenCalledWith('hanauma-bay', expect.objectContaining({ entry: 'north-beach' }))
})

test('search changes chart and travel action, Escape clears before leaving', async () => {
  const { screen, click, actions } = explore(true)
  vi.mocked(survey).mockResolvedValueOnce({
    info: { id: 'hanauma-bay', entries: [{ id: 'north-beach', name: 'North' }], sea: {} },
  } as Survey)
  const input = screen.root.querySelector('input')!
  input.value = 'Hanauma'
  input.dispatchEvent(new document.defaultView!.Event('input'))
  await vi.waitFor(() => expect(screen.root.querySelector('.primary')?.textContent).toContain('North'))
  click('.primary')
  expect(actions.travel).toHaveBeenCalledWith('hanauma-bay', expect.anything())
  expect(screen.escape()).toBeUndefined()
  expect(input.value).toBe('')
  expect(screen.escape()).toBe(false)
})
