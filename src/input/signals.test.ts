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
