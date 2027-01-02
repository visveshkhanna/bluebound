import { expect, test, vi } from 'vitest'
import { Signals } from './signals'

test('a tap sends OK, holding leaves a live list until a choice or cancellation', () => {
  const signals = new Signals()
  const ok = vi.fn(), wait = vi.fn()
  const list = [{ name: 'OK', send: ok }, { name: 'Wait', send: wait }]
  signals.show(list, 0)
  signals.release(90)
  expect(ok).toHaveBeenCalledOnce()
  expect(signals.open).toBe(false)
  signals.show(list, 100)
  signals.release(500)
  expect(signals.visible).toBe(true)
  signals.pick(1)
  expect(wait).toHaveBeenCalledOnce()
  signals.show(list, 600)
  signals.close()
  signals.release(630)
  expect(ok).toHaveBeenCalledOnce()
  expect(signals.open).toBe(false)
})

test('without number keys the lit choice is moved and sent, and letting go does not send the first', () => {
  const signals = new Signals()
  const sent: string[] = []
  const list = ['ok', 'wait', 'up'].map((name) => ({ name, send: () => void sent.push(name) }))
  signals.show(list, performance.now())
  signals.stay()
  signals.release(performance.now())
  signals.step(-1)
  signals.pick(signals.at)
  expect(sent).toEqual(['up'])
})
