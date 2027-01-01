import { CanvasTexture, Group, Mesh, MeshLambertNodeMaterial, PlaneGeometry, SRGBColorSpace } from 'three/webgpu'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { Ground } from '../ground'
import type { ReefLook } from '../../site/site'

type Trail = NonNullable<ReefLook['trail']>

function panel({ title, lines }: Trail[number], number: number, direction: number) {
  const canvas = document.createElement('canvas')
  canvas.width = 768
  canvas.height = 448
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#073038'
  ctx.fillRect(0, 0, 768, 448)
  ctx.strokeStyle = '#b9e2ce'
  ctx.lineWidth = 5
  ctx.strokeRect(14, 14, 740, 420)
  ctx.fillStyle = '#ffda7c'
  ctx.font = 'bold 55px Arial'
  ctx.fillText(String(number).padStart(2, '0'), 42, 94)
  ctx.fillStyle = '#fffbdb'
  ctx.fillText(title, 134, 94, 575)
  ctx.textAlign = 'center'
  ctx.font = 'bold 52px Arial'
  lines.forEach((line, i) => ctx.fillText(line, 384, 202 + i * 66, 704))
  ctx.translate(384, 352)
  ctx.rotate(direction)
  ctx.beginPath()
  ctx.moveTo(-38, 14)
  ctx.lineTo(0, -18)
  ctx.lineTo(38, 14)
  ctx.lineWidth = 14
  ctx.strokeStyle = '#ffda7c'
  ctx.stroke()
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 4
  return map
}

export function trail(ground: Ground, signs: Trail) {
  const group = new Group()
  const base = new RoundedBoxGeometry(1.81, 0.48, 1.11, 2, 0.055)
  const face = new PlaneGeometry(1.68, 0.98).rotateX(-Math.PI / 2)
  const stone = new MeshLambertNodeMaterial({ color: 0xb7a98b })
  signs.forEach((sign, i) => {
    const { x, z } = sign
    const next = signs[i + 1] ?? signs[i - 1] ?? sign
    const direction = Math.atan2(next.x - x, z - next.z)
    const slab = new Mesh(base, stone)
    const top = new Mesh(face, new MeshLambertNodeMaterial({ map: panel(sign, i + 1, direction) }))
    const y = ground.heightAt(x, z)
    slab.position.set(x, y - 0.055, z)
    slab.rotation.x = Math.atan(ground.heightAt(x, z - 0.5) - ground.heightAt(x, z + 0.5))
    slab.rotation.z = Math.atan((ground.heightAt(x + 0.9, z) - ground.heightAt(x - 0.9, z)) / 1.8)
    top.position.y = 0.243
    slab.add(top)
    slab.castShadow = slab.receiveShadow = top.receiveShadow = true
    group.add(slab)
  })
  return group
}
