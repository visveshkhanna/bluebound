import { el } from './dom'

function button(name: string, click: () => void) {
  const b = el('button', { type: 'button' }, name)
  b.dataset.item = ''
  b.onclick = click
  return b
}

export function spell(grid: HTMLElement, q: HTMLInputElement, done: string, change: () => void, finish: () => void) {
  if (!grid.childElementCount) {
    for (const cap of [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,- ', 'Delete', done]) {
      grid.append(button(cap === ' ' ? 'Space' : cap, () => {
        if (cap === done) {
          grid.hidden = true
          return finish()
        }
        q.value = cap === 'Delete' ? q.value.slice(0, -1) : (q.value + cap).slice(0, q.maxLength)
        change()
      }))
    }
    grid.addEventListener('focusout', e => {
      if (!grid.contains(e.relatedTarget as Node | null)) grid.hidden = true
    })
  }
  grid.hidden = false
  grid.querySelector('button')!.focus()
}
