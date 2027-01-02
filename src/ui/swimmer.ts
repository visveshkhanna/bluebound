import { gearList, owns, type GearItem } from '../game/gear'
import { goals, swimwearColours } from '../game/goals'
import type { Look, Profile } from '../game/profile'
import type { Gear } from '../sim/types'
import type { Sex } from '../people/manner'
import { FIGURES, HEIGHTS } from '../people/builds'
import { TALL } from '../view/character/tall'
import { HAIRS, PATTERNS, SKINS, SWIMWEAR } from '../view/character/looks'
import { clean, LONGEST } from '../game/name'
import { el } from './dom'
import { explain, pick, type Row } from './rows'
import { foot, type Screen } from './screens'

interface SwimmerActions {
  profile(): Profile
  sex(): Sex
  /** Whether the water is so cold that everybody is given a dry suit. */
  cold?: boolean
  /** Settles once the other body can be seen. */
  become(sex: Sex): Promise<void>
  /** Shows the look on the body. */
  wear(look: Look): void
  /** Shows what is worn and carried, with the board in hand or left on the sand. */
  equip(gear: Gear, board: boolean): void
  save(): void
  /** The player goes by another name now. */
  named(name: string): void
  /** Turns the body, in radians. */
  turn(by: number): void
  /** Frames the body, or lets go of it. */
  frame(on: boolean): void
  back(): void
}

const COLOURS: readonly { id: string; name: string; colour: string; unlock?: string }[] = [
  { id: 'navy', name: 'Navy', colour: '#1f3f66' }, { id: 'teal', name: 'Teal', colour: '#1d6f78' }, { id: 'black', name: 'Black', colour: '#22262b' },
  { id: 'brick', name: 'Brick', colour: '#9c3b2c' }, { id: 'sand', name: 'Sand', colour: '#c8b083' },
  ...swimwearColours,
]

const SLOTS: readonly { slot: keyof Gear; name: string; help: string }[] = [
  { slot: 'mask', name: 'Mask', help: 'What you look through.' },
  { slot: 'fins', name: 'Fins', help: 'Worn in the water.' },
  { slot: 'suit', name: 'Suit', help: 'Keeps you warm where the water is cold.' },
  { slot: 'belt', name: 'Weights', help: 'Help you sink.' },
  { slot: 'knife', name: 'Dive knife', help: 'Cut free of line or kelp.' },
  { slot: 'tank', name: 'Cylinder', help: 'For scuba diving.' },
  { slot: 'wrist', name: 'Wrist', help: 'Something to read under water.' },
  { slot: 'scooter', name: 'Scooter', help: 'For long swims. The motor can scare animals away.' },
  { slot: 'board', name: 'Board', help: 'For surfing.' },
]

/** Where the lines for gear begin. */
const GEAR = 8

/** Who swims, how they look and what they carry, beside the swimmer. */
export class SwimmerScreen implements Screen {
  readonly root = el('section', { className: 'swimmer' })
  readonly reach = 0.52
  readonly binding = 'gear'
  /** Set to begin at the gear the next time it opens. */
  gearFirst = false
  private readonly called = el('input', { type: 'text', maxLength: LONGEST, placeholder: 'Your name', autocomplete: 'off' })
  private readonly list = el('div', { className: 'lines' })
  private readonly name = el('h3')
  private readonly text = el('div', { className: 'explain-text' })
  private readonly status = el('p', { className: 'swimmer-status' })

  constructor(private readonly actions: SwimmerActions) {
    this.status.setAttribute('role', 'status')
    this.root.setAttribute('role', 'dialog')
    this.root.setAttribute('aria-label', 'Swimmer')
    const space = el('div', { className: 'swimmer-space' })
    space.onpointerdown = (e) => space.setPointerCapture(e.pointerId)
    space.onpointermove = (e) => space.hasPointerCapture(e.pointerId) && actions.turn(e.movementX * 0.01)
    this.root.append(
      space,
      el('header', {}, el('h2', {}, 'Swimmer'), this.called),
      this.list,
      el('aside', { className: 'plate explain' }, this.name, this.text, this.status),
      foot([['↑ ↓', 'Choose'], ['← →', 'Change'], ['Drag', 'Turn']], { label: 'Back', go: actions.back }),
    )
    this.called.setAttribute('aria-label', 'Your name')
    this.called.onchange = () => {
      const name = (this.called.value = clean(this.called.value))
      actions.profile().name = name
      actions.save()
      actions.named(name)
    }
    explain(this.list, ({ name, text }) => {
      this.name.textContent = name
      this.text.replaceChildren(...text.split('\n\n').filter(Boolean).map((t) => el('p', {}, t)))
    })
  }

  open(): void {
    this.actions.frame(true)
    this.actions.equip(this.actions.profile().gear, false)
    this.called.value = this.actions.profile().name ?? ''
    this.fill()
  }

  close(): void {
    this.actions.frame(false)
  }

  tilt(x: number): void {
    this.actions.turn(x * 3)
  }

  private fill(): void {
    const { actions } = this
    const profile = actions.profile()
    const { look } = profile
    const sex = actions.sex()
    const won = (item: { id: string; unlock?: string | undefined }) => owns(profile, item)
    const wear = (change: Partial<Look>) => {
      Object.assign(look, change)
      actions.wear(look)
      actions.save()
    }
    const colours = COLOURS.filter(won)
    const more = COLOURS.length - colours.length
    const rows: Row[] = [
      pick<Sex>({
        name: 'Body', help: 'Both swim equally well.',
        options: [{ value: 'man', label: 'Man' }, { value: 'woman', label: 'Woman' }],
        read: () => actions.sex(),
        write: (next) => void this.change(next),
      }),
      pick({ name: 'Build', help: 'The shape of your body. Every build swims, rides and wears its gear equally well.', options: FIGURES.map((f) => ({ value: f.id, label: f.name[sex] })), read: () => look.build ?? 'usual', write: (build) => wear({ build }) }),
      pick<string>({ name: 'Height', help: 'How tall you stand. Taller people can stand in slightly deeper water.', options: HEIGHTS.map((h) => ({ value: h.id, label: `${Math.round(100 * TALL[sex] * h.scale)} cm` })), read: () => look.height ?? 'usual', write: (height) => wear({ height }) }),
      pick({ name: 'Skin', help: 'How light or dark your skin is.', options: SKINS.map((s) => ({ value: s.id, label: s.name, swatch: s.swatch })), read: () => look.skin ?? 'light', write: (skin) => wear({ skin }) }),
      pick({ name: 'Hair', help: 'The colour of your hair. Water darkens it for a while.', options: HAIRS.map((h) => ({ value: h.id, label: h.name, swatch: h.swatch })), read: () => look.hairColour ?? 'natural', write: (hairColour) => wear({ hairColour }) }),
      pick({ name: 'Swimwear', help: 'The cut of what you swim in.', options: SWIMWEAR.map((s) => ({ value: s.id, label: s.name[sex] })), read: () => look.swimwear ?? 'usual', write: (swimwear) => wear({ swimwear }) }),
      pick({
        name: 'Colour', help: more ? `${more} more can be won by reaching goals.` : 'The main colour of your swimwear.',
        options: colours.map((c) => ({ value: c.colour, label: c.name, swatch: c.colour })),
        read: () => look.swimwearColour ?? colours[sex === 'man' ? 0 : 1]?.colour ?? '', write: (swimwearColour) => wear({ swimwearColour }),
      }),
      pick<string>({ name: 'Pattern', help: 'What is printed on it.', options: PATTERNS.map((p) => ({ value: p.id, label: p.name })), read: () => look.swimwearPattern ?? (sex === 'man' ? 'panels' : 'plain'), write: (swimwearPattern) => wear({ swimwearPattern }) }),
      ...SLOTS.map(({ slot, name, help }) => {
        const all = gearList.filter((g) => g.slot === slot)
        const own = all.filter(won)
        const locked = all.filter((g) => !own.includes(g)).map((g) => `${g.name}: reach the goal “${goals.find((o) => o.id === g.unlock)?.name}”.`)
        const issued = slot === 'suit' && actions.cold ? gearList.find((g) => g.id === 'dry') : undefined
        if (issued) return pick<string>({ name, help: 'Nobody goes into this water without one.', options: [{ value: issued.id, label: issued.name, help: `${issued.description}${effectsOf(issued)}` }], read: () => issued.id, write: () => {} })
        const row = pick<string>({
          name,
          help: [help, ...locked].join(' '),
          options: [{ value: '', label: 'None', none: true }, ...own.map((g) => ({ value: g.id, label: g.name, help: `${g.description}${effectsOf(g)}` }))],
          read: () => profile.gear[slot] ?? '',
          write: (id) => {
            if (id) profile.gear[slot] = id
            else delete profile.gear[slot]
            actions.equip(profile.gear, slot === 'board')
            actions.save()
          },
        })
        row.root.addEventListener('focus', () => actions.equip(profile.gear, slot === 'board'))
        return row
      }),
      ...(['bag', 'recorder'] as const).map(tool => pick({
        name: tool === 'bag' ? 'Mesh bag' : 'Hydrophone',
        help: tool === 'bag' ? 'Use near litter. Empty at a blue bin, lifeguard or boat.' : 'Take out the recorder. Aim and hold Use. Listen again in Notebook › Finds.',
        options: [{ value: false, label: 'Packed' }, { value: true, label: 'Leave behind' }],
        read: () => !!profile.stowed?.[tool],
        write: value => {
          ;(profile.stowed ??= {})[tool] = value
          actions.save()
        },
      })),
    ]
    rows[GEAR]!.root.classList.add('apart')
    const at = this.gearFirst ? GEAR : [...this.list.children].indexOf(document.activeElement as Element)
    this.gearFirst = false
    this.list.replaceChildren(...rows.map((r) => r.root))
    ;(this.list.children[Math.max(0, at)] as HTMLElement).focus({ preventScroll: true })
  }

  private async change(sex: Sex): Promise<void> {
    this.status.textContent = `Getting the ${sex} ready…`
    try {
      await this.actions.become(sex)
      this.status.textContent = ''
    } catch {
      this.status.textContent = `The ${sex} could not be loaded. Check your connection and choose again.`
    }
    if (this.root.isConnected) this.fill()
  }
}

function effectsOf({ effects: e }: GearItem): string {
  const parts: string[] = []
  const change = (n: number | undefined, more: string, less: string) => n && n !== 1 && parts.push(`${Math.round(Math.abs(n - 1) * 100)}% ${n > 1 ? more : less}`)
  change(e.speed, 'faster', 'slower')
  change(e.effort, 'more effort', 'less effort')
  if (e.warmth) parts.push(`keeps out ${Math.round(e.warmth * 100)}% of the cold`)
  if (e.depth) parts.push(`${e.depth} m deeper in comfort`)
  const text = parts.join(', ')
  return text ? `\n\n${text[0]!.toUpperCase()}${text.slice(1)}.` : ''
}
