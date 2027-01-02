export function markings(id: string) {
  let seed = 17
  for (const c of id) seed = (Math.imul(seed, 31) + c.charCodeAt(0)) >>> 0
  const count = 2 + seed % 4
  const pale = !!(seed & 4)
  const slant = (seed & 8 ? 1 : -1) * (0.2 + (seed % 7) / 15)
  const offset = ((seed >>> 4) % 21 - 10) / 100
  return { count, pale, slant, offset, description: count + (pale ? ' pale' : ' dark') + ' spots in a ' + (Math.abs(slant) > 0.4 ? 'steep' : 'shallow') + ' diagonal' }
}
