import { parseHTML } from 'linkedom'
import { afterEach, expect, test, vi } from 'vitest'
import { PLACES } from '../site/places'
import { Welcome, type Arrival } from './welcome'

afterEach(() => vi.unstubAllGlobals())

function begin(random = () => 0) {
  const { document, Event } = parseHTML('<body></body>')
  vi.stubGlobal('document', document)
  vi.stubGlobal('Image', class { decode = () => new Promise(() => {}) })
  const done = vi.fn<(a: Arrival) => void>()
  const screen = new Welcome(() => {}, { character: 'man' }, done, random)
  const give = (name: string) => {
    screen.root.querySelector('input')!.value = name
    screen.root.querySelector('form')!.onsubmit!(new Event('submit', { cancelable: true }) as unknown as SubmitEvent)
  }
  const choose = (text: string) => [...screen.root.querySelectorAll<HTMLButtonElement>('.card')].find((b) => b.querySelector('strong')!.textContent === text)!.click()
  return { screen, done, give, choose }
}

test('a newcomer gives a name, chooses who swims and where, and begins there', () => {
  const { screen, done, give, choose } = begin()
  give('  Asha \n Rao ')
  expect(screen.root.textContent).toContain('Nice to meet you, Asha Rao')
  choose('Woman')
  choose('Trunk Bay')
  expect(done).toHaveBeenCalledExactlyOnceWith({ name: 'Asha Rao', character: 'woman', place: PLACES.find((p) => p.id === 'trunk-bay') })
})

test('going back keeps what was answered, and no name is an answer too', () => {
  const { screen, done, give, choose } = begin()
  give('Kim')
  screen.escape()
  expect(screen.root.querySelector('input')!.value).toBe('Kim')
  give('')
  choose('Man')
  choose('La Jolla Cove and Shores')
  expect(done.mock.calls[0]![0].name).toBe('')
})

test('a surprise is never one of the hard places', () => {
  for (let i = 0; i < 1; i += 0.07) {
    const { done, give, choose } = begin(() => i)
    give('')
    choose('Man')
    choose('Surprise me')
    expect(done.mock.calls[0]![0].place.difficulty).not.toBe('hard')
  }
})
