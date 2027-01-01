type Child = Node | string

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<Omit<HTMLElementTagNameMap[K], 'style'>> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children)
  return node
}

/** A named set of radio buttons. Returns the group and a reader for the chosen value. */
export function choice<T extends string>(
  legend: string,
  name: string,
  options: readonly { value: T; label: string; note?: string }[],
  selected: T,
  onChange: (value: T) => void = () => {},
): HTMLFieldSetElement {
  const group = el('fieldset', { className: 'choice' }, el('legend', {}, legend))
  for (const { value, label, note } of options) {
    const input = el('input', { type: 'radio', name, value, checked: value === selected })
    input.addEventListener('change', () => input.checked && onChange(value))
    const text = el('span', {}, label)
    if (note) text.append(el('small', {}, note))
    group.append(el('label', {}, input, text))
  }
  return group
}
