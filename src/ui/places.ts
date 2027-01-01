import { addressOf, PLACES } from '../site/places'
import { el } from './dom'

/** The first screen: every place as a picture to pick. Each is a plain link, so that leaving one frees all it used. */
export function createPlaces(search: string, unknown?: string): HTMLElement {
  const note = el('p', { className: 'status' }, unknown ? `There is no place called “${unknown}”. Choose one of these.` : '')
  note.setAttribute('role', 'status')
  const cards = PLACES.map((place) => {
    const picture = el('img', { src: `${import.meta.env.BASE_URL}sites/${place.id}/card.webp`, alt: '', width: 960, height: 600 })
    return el(
      'li',
      {},
      el(
        'a',
        { href: addressOf(place, search) },
        picture,
        el('div', { className: 'place-text' }, el('h2', {}, place.name), el('p', { className: 'place-region' }, place.region), el('p', {}, place.line)),
      ),
    )
  })
  return el('main', { className: 'places' }, el('div', { className: 'places-page' }, el('h1', {}, 'Bluebound'), el('p', { className: 'places-ask' }, 'Where do you want to swim?'), note, el('ul', {}, ...cards)))
}
