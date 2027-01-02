import { buildSite, HeightGrid, loadIce, type Site, type SiteInfo } from '../site'
import type { Built } from './build'
import { Names, type NameFile } from './names'
import { learn, sceneOf, type Scene } from './scenes'
import type { Answer } from './worker'
import { bearing } from './world'

/** Why a scene could not be made, in words for the player, and the closest coast if there is one. */
export class Unmade extends Error {
  constructor(text: string, readonly instead?: Scene) {
    super(text)
  }
}

let names: Promise<Names> | undefined

/** The names of coasts all over the world, which are fetched once somebody searches. */
export function worldNames(): Promise<Names> {
  names ??= fetch(`${import.meta.env.BASE_URL}world/names.json`).then(async (r) => {
    if (!r.ok) throw new Error(`Could not load the names of coasts (${r.status})`)
    return new Names((await r.json()) as NameFile)
  })
  names.catch(() => (names = undefined))
  return names
}

let worker: Worker | undefined
let busy: Promise<unknown> = Promise.resolve()
const made = new Map<string, Promise<Built>>()

/** Builds a scene beside the page, so that nothing stops meanwhile. The last few stay at hand. */
export function makeScene(id: string, report: (share: number, text: string) => void = () => {}): Promise<Built> {
  const before = made.get(id)
  if (before) return before
  const scene = sceneOf(id)
  if (!scene) return Promise.reject(new Unmade('There is no such place.'))
  const coming = busy.then(() => run(scene, report))
  busy = coming.catch(() => {})
  made.set(id, coming)
  coming.catch(() => made.delete(id))
  if (made.size > 2) made.delete(made.keys().next().value!)
  return coming
}

function run(scene: Scene, report: (share: number, text: string) => void): Promise<Built> {
  worker ??= new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  const mine = worker
  return new Promise((resolve, reject) => {
    mine.onerror = () => {
      worker = undefined
      mine.terminate()
      reject(new Unmade('The scene could not be built in this browser.'))
    }
    mine.onmessage = ({ data }: MessageEvent<Answer>) => {
      if (data.at === 'progress') return report(data.share, data.text)
      if (data.at === 'done') {
        learn({ ...sceneOf(scene.id)!, body: data.body })
        return resolve(data.built)
      }
      if (data.at === 'failed') {
        return reject(new Unmade(data.offline ? `You are offline. ${scene.name} needs a connection the first time, to fetch open maps of it.` : `The open maps of ${scene.name} could not be fetched. Check your connection, then choose it again.`))
      }
      const near = data.nearest
      if (!near) return reject(new Unmade(`There is no shore anywhere near ${scene.name}.`))
      void worldNames().then((n) => {
        const km = Math.round(near.away)
        reject(new Unmade(`There is no shore within 30 km of ${scene.name}. The closest coast is ${near.name ? `near ${near.name}, ` : ''}${km.toLocaleString('en')} km to the ${bearing(scene, near)}.`, n.at(near, near.name)))
      }, () => reject(new Unmade(`There is no shore within 30 km of ${scene.name}.`)))
    }
    mine.postMessage({ id: scene.id, name: scene.name, region: scene.region, latitude: scene.latitude, longitude: scene.longitude } satisfies Scene)
  })
}

/** As much of a scene as its chart needs. */
export async function surveyScene(id: string, report?: (share: number, text: string) => void): Promise<{ info: SiteInfo; terrain: HeightGrid }> {
  const { info, heights } = await makeScene(id, report)
  return { info, terrain: new HeightGrid(info.grid, heights) }
}

/** A scene to swim in. */
export async function loadScene(id: string, report: (share: number, text: string) => void): Promise<Site> {
  const { info, heights, far, skyline, town } = await makeScene(id, report)
  rest()
  const ice = info.frost && await loadIce()
  return Object.assign(buildSite(info, heights, far, town, undefined, undefined, ice), { skyline })
}

/** Lets go of the worker and of what it made. */
function rest(): void {
  worker?.terminate()
  worker = undefined
  made.clear()
}
