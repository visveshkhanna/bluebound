import { el } from './dom'

/** What the panel beside a list says about the line that is chosen. */
export interface Help {
  name: string
  text: string
}

export interface Row {
  readonly root: HTMLElement
  /** Reads the value again. */
  refresh(): void
}

interface Value<T> {
  name: string
  help: string | (() => string)
  read(): T
  write(value: T): void
}

const describe = new WeakMap<HTMLElement, () => Help>()

/** Tells `show` about whichever line has the focus. */
export function explain(list: HTMLElement, show: (help: Help) => void): () => void {
  const say = () => {
    const line = document.activeElement?.closest<HTMLElement>('.line')
    const help = line && list.contains(line) && describe.get(line)
    if (help) show(help())
  }
  list.addEventListener('focusin', say)
  return say
}

/** Values to choose from in order, with left and right. Few enough show as one mark each. */
export function pick<T extends string | number | boolean>(
  spec: Value<T> & { options: readonly { value: T; label: string; help?: string; swatch?: string; none?: boolean }[] },
): Row {
  const { options } = spec
  const shown = el('output')
  const marks = options.map(({ swatch, none }) => {
    // Nothing chosen is a scale with nothing on it.
    if (none) return

    const mark = el('i', { className: swatch ? 'swatch' : 'pip' })
    if (swatch) mark.style.background = swatch
    return mark
  })
  const less = el('button', { type: 'button', tabIndex: -1, className: 'turn' }, '‹')
  const more = el('button', { type: 'button', tabIndex: -1, className: 'turn' }, '›')
  for (const b of [less, more]) b.setAttribute('aria-hidden', 'true')
  const scale = el('span', { className: options.some((o) => o.swatch) ? 'swatches' : 'pips' }, ...marks.filter((m) => !!m))
  const root = el('div', { className: 'line', tabIndex: 0 }, el('span', { className: 'line-name' }, spec.name), el('span', { className: 'line-value' }, less, shown, more), scale)
  root.dataset.item = 'value'
  root.setAttribute('role', 'slider')
  root.setAttribute('aria-label', spec.name)
  root.setAttribute('aria-valuemin', '1')
  root.setAttribute('aria-valuemax', String(options.length))
  const at = () => Math.max(0, options.findIndex((o) => o.value === spec.read()))
  const refresh = () => {
    const n = at()
    shown.textContent = options[n]!.label
    root.setAttribute('aria-valuenow', String(n + 1))
    root.setAttribute('aria-valuetext', options[n]!.label)
    marks.forEach((m, i) => m?.classList.toggle('on', i === n))
    less.disabled = n === 0
    more.disabled = n === options.length - 1
  }
  const set = (n: number) => {
    const option = options[Math.min(options.length - 1, Math.max(0, n))]!
    if (option.value === spec.read()) return
    spec.write(option.value)
    refresh()
    root.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
  }
  less.onclick = () => set(at() - 1)
  more.onclick = () => set(at() + 1)
  marks.forEach((m, i) => m && (m.onclick = () => set(i === at() && options[0]!.none ? 0 : i)))
  root.onkeydown = (e) => {
    if (e.code === 'ArrowLeft') set(at() - 1)
    else if (e.code === 'ArrowRight') set(at() + 1)
    else if (e.code === 'Enter' || e.code === 'Space') set((at() + 1) % options.length)
    else return
    e.preventDefault()
  }
  describe.set(root, () => {
    const own = options[at()]!.help
    const general = typeof spec.help === 'function' ? spec.help() : spec.help
    return { name: spec.name, text: own ? `${general}\n\n${own}` : general }
  })
  refresh()
  return { root, refresh }
}

export function flip(spec: Value<boolean>): Row {
  return pick({ ...spec, options: [{ value: false, label: 'Off', none: true }, { value: true, label: 'On' }] })
}

/** An amount along a scale, drawn as the scale bar of a chart. */
export function slide(spec: Value<number> & { from: number; to: number; step: number; text(value: number): string; parts?: number }): Row {
  const { from, to, step, text, parts = 10 } = spec
  const shown = el('output')
  const bar = el('span', { className: 'scale' })
  bar.style.setProperty('--parts', String(parts))
  const root = el('div', { className: 'line', tabIndex: 0 }, el('span', { className: 'line-name' }, spec.name), el('span', { className: 'line-value' }, shown), bar)
  root.dataset.item = 'value'
  root.setAttribute('role', 'slider')
  root.setAttribute('aria-label', spec.name)
  root.setAttribute('aria-valuemin', String(from))
  root.setAttribute('aria-valuemax', String(to))
  const refresh = () => {
    const value = spec.read()
    shown.textContent = text(value)
    bar.style.setProperty('--at', `${((value - from) / (to - from)) * 100}%`)
    root.setAttribute('aria-valuenow', String(value))
    root.setAttribute('aria-valuetext', text(value))
  }
  const set = (value: number) => {
    const next = Math.min(to, Math.max(from, from + Math.round((value - from) / step) * step))
    const clean = Math.round(next * 1000) / 1000
    if (clean === spec.read()) return
    spec.write(clean)
    refresh()
    root.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
  }
  root.onkeydown = (e) => {
    const big = e.shiftKey ? 5 : 1
    if (e.code === 'ArrowLeft') set(spec.read() - step * big)
    else if (e.code === 'ArrowRight') set(spec.read() + step * big)
    else if (e.code === 'Home') set(from)
    else if (e.code === 'End') set(to)
    else return
    e.preventDefault()
  }
  const drag = (e: PointerEvent) => {
    const { left, width } = bar.getBoundingClientRect()
    set(from + ((e.clientX - left) / width) * (to - from))
  }
  bar.onpointerdown = (e) => {
    bar.setPointerCapture(e.pointerId)
    drag(e)
  }
  bar.onpointermove = (e) => bar.hasPointerCapture(e.pointerId) && drag(e)
  describe.set(root, () => ({ name: spec.name, text: typeof spec.help === 'function' ? spec.help() : spec.help }))
  refresh()
  return { root, refresh }
}

/** `sure` is what it asks for before something that cannot be undone: it then takes a second press. */
export function act(name: string, help: string, go: () => void, className = '', sure = ''): Row {
  const label = el('span', { className: 'line-name' }, name)
  const root = el('button', { type: 'button', className: `line act ${className}` }, label)
  root.dataset.item = ''
  const calm = () => {
    if (!sure) return
    label.textContent = name
    root.classList.remove('sure')
  }
  root.onclick = () => {
    if (sure && !root.classList.contains('sure')) {
      root.classList.add('sure')
      label.textContent = sure
      return
    }
    calm()
    go()
  }
  root.onblur = calm
  describe.set(root, () => ({ name, text: help }))
  return { root, refresh() {} }
}

/** A line of its own making, that still tells the panel about itself. */
export function custom(root: HTMLElement, help: () => Help, refresh = () => {}): Row {
  root.classList.add('line')
  describe.set(root, help)
  return { root, refresh }
}
