import { CatmullRomCurve3, Group, Mesh, MeshStandardNodeMaterial, SphereGeometry, TubeGeometry, Vector3 } from 'three/webgpu'
import { reachOf, tideOf } from '../sim/tide'
import type { Site } from '../site/site'
import { CLOSE } from './shadows'

/** Loops caught on the bottom, lifted by a cork. */
export function lostLines(site: Site) {
  const lines = new Group()
  const tide = tideOf(site.info.id)
  const top = -2.6 - (tide ? reachOf(tide) : 0)
  if (/pool/.test(site.info.id)) return lines
  const cord = new MeshStandardNodeMaterial({ color: 0xb3c69a, roughness: 0.4 })
  const cork = new MeshStandardNodeMaterial({ color: 0xe57732 })
  const coil = new TubeGeometry(new CatmullRomCurve3([
    new Vector3(-0.48, -0.2, 0.16), new Vector3(-0.36, 0.8, 0.24), new Vector3(0.3, 1.02, 0.06),
    new Vector3(0.44, 0.45, -0.1), new Vector3(-0.1, 0.36, -0.08), new Vector3(-0.18, 0.92, 0.04),
    new Vector3(0, 1.45, 0),
  ]), 48, 0.007, 5)
  const float = new SphereGeometry(0.048, 10, 6)
  for (const spot of site.info.regions) {
    const x = spot.x + Math.min(4, spot.radius * 0.4), z = spot.z
    const y = site.terrain.heightAt(x, z)
    if (y > top || y < -24 || spot.offshore) continue
    const line = new Mesh(coil, cord)
    line.position.set(x, y, z)
    const buoy = new Mesh(float, cork)
    buoy.position.y = 1.45
    buoy.scale.y = 1.6
    line.layers.set(CLOSE)
    buoy.layers.set(CLOSE)
    line.add(buoy)
    lines.add(line)
  }
  return lines
}
