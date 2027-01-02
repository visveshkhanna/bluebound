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
    weather: new Weather(), picture() {}, back() {}, units: () => 'metric' as const, changed: vi.fn(), travel: vi.fn(), enter: vi.fn(),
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
  const button = screen.root.querySelector<HTMLButtonElement>('.primary')!
  button.dispatchEvent(new document.defaultView!.Event('blur'))
  expect(button.textContent).toContain('North')
  click('.primary')
  expect(button.textContent).toContain('North')
  expect(actions.travel).toHaveBeenCalledWith('hanauma-bay', expect.anything())
  expect(screen.escape()).toBeUndefined()
  expect(input.value).toBe('')
  expect(screen.escape()).toBe(false)
})

test('a controller can spell a query and back out without leaving Explore', async () => {
  const { device } = await import('../input/device')
  device.use('pad')
  try {
    const { screen } = explore(true)
    const input = screen.root.querySelector('input')!
    const press = new document.defaultView!.Event('keydown')
    input.dispatchEvent(Object.assign(press, { key: 'Enter' }))
    const grid = screen.root.querySelector<HTMLElement>('.spell')!
    expect(grid.hidden).toBe(false)
    const choose = (name: string) => [...grid.querySelectorAll('button')].find(b => b.textContent === name)!.click()
    for (const key of ['W', 'A', 'X', 'Delete', 'I', 'M']) choose(key)
    expect(input.value).toBe('WAIM')
    expect(screen.root.querySelector('.place[aria-pressed=true]')?.textContent).toContain('Waimea')
    screen.escape()
    expect(grid.hidden).toBe(true)
    screen.escape()
    expect(input.value).toBe('')
  } finally {
    device.use('keys')
  }
})
