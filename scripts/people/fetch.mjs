/** Downloads the Rocketbox source files that build.mjs needs: node fetch.mjs <cache folder> */
import fs from 'node:fs'
import path from 'node:path'
import { DRESSED, MEN, MOTIONS, SWIM, WOMEN } from './cast.mjs'

const REPO = 'microsoft/Microsoft-Rocketbox'
const cache = process.argv[2]
const { tree } = await (await fetch(`https://api.github.com/repos/${REPO}/git/trees/master?recursive=1`)).json()
const files = tree.filter((e) => e.path.startsWith('Assets/')).map((e) => e.path)
const whole = { ...DRESSED, ...Object.fromEntries(Object.values(SWIM)) }
const people = { ...MEN, ...WOMEN, ...whole }
const jobs = []
const want = (kind, name) => {
  const from = files.find((f) => f.endsWith(`/${name}`))
  if (from) jobs.push([from, path.join(cache, kind, name)])
}
for (const [folder, tex] of Object.entries(people)) {
  want('fbx', `${folder}.fbx`)
  for (const t of ['head_color', 'head_normal', 'opacity_color', ...(whole[folder] ? ['body_color', 'body_normal'] : [])]) want('tex', `${tex}_${t}.tga`)
}
for (const [folder, tex] of Object.values(SWIM)) {
  want('face', `${folder}_facial.fbx`)
  for (const part of ['head', 'body']) want('tex', `${tex}_${part}_specular.tga`)
}
for (const [, file] of MOTIONS) want('an', `${file}.max.fbx`)
const todo = jobs.filter(([, to]) => !fs.existsSync(to))
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let job; (job = todo.pop()); ) {
    const [from, to] = job
    const r = await fetch(`https://raw.githubusercontent.com/${REPO}/master/${from}`, { signal: AbortSignal.timeout(120000) })
    if (!r.ok) throw new Error(`${from}: ${r.status}`)
    fs.mkdirSync(path.dirname(to), { recursive: true })
    fs.writeFileSync(to, Buffer.from(await r.arrayBuffer()))
  }
}))
console.log(`${jobs.length} files ready`)
