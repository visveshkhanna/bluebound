import { readdirSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

test('each animal model, recording and source photograph has a local credit', () => {
  const life = readFileSync('public/life/LICENSE.txt', 'utf8')
  for (const file of readdirSync('public/life', { recursive: true, encoding: 'utf8' })) {
    if (/\.(bin|glb|ogg)$/.test(file)) expect(life).toContain(file.replaceAll('\\', '/'))
  }
  for (const set of ['species', 'caribbean']) {
    const fish: Record<string, { photo: { page: string; by: string; licence: string } }> =
      JSON.parse(readFileSync(`scripts/fish/${set}.json`, 'utf8'))
    for (const { photo } of Object.values(fish)) {
      const line = life.split('\n').find(row => row.includes(photo.page))
      expect(line).toContain(photo.licence)
      if (photo.by) expect(line).toContain(photo.by)
    }
  }
  const sound = readFileSync('public/sound/credits.txt', 'utf8')
  for (const file of readdirSync('public/sound')) {
    if (file.endsWith('.ogg')) expect(sound).toContain(file)
    if (file.endsWith('.flac')) expect(sound).toContain(file.match(/cc0-(\d+)/)![1])
  }
})
