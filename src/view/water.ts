import {
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  DoubleSide,
  Mesh,
  MeshBasicNodeMaterial,
  OneFactor,
  OneMinusSrcAlphaFactor,
  type Node,
  type Texture,
} from 'three/webgpu'
import {
  abs,
  cameraPosition,
  dot,
  exp,
  float,
  Fn,
  frontFacing,
  length,
  max,
  mix,
  normalize,
  positionLocal,
  positionWorld,
  pow,
  reflect,
  select,
  smoothstep,
  texture,
  uniform,
  varying,
  vec3,
  vec4,
} from 'three/tsl'
import type { Ground } from './ground'
import type { Medium } from './medium'

const SPOKES = 192
const RINGS = 200
const INNER = 0.2
const OUTER = 6800

/**
 * Rings around the eye, fine near it and coarse at the horizon. They are listed from the inside
 * out, so nearer waves are drawn first and hide the ones behind.
 */
function disc(): BufferGeometry {
  const position = new Float32Array((1 + RINGS * SPOKES) * 3)
  const index: number[] = []
  for (let r = 0; r < RINGS; r++) {
    const radius = INNER * (OUTER / INNER) ** (r / (RINGS - 1))
    for (let s = 0; s < SPOKES; s++) {
      const angle = (s / SPOKES) * 2 * Math.PI
      const a = 1 + r * SPOKES + s
      const b = 1 + r * SPOKES + ((s + 1) % SPOKES)
      position.set([Math.cos(angle) * radius, 0, Math.sin(angle) * radius], a * 3)
      if (r === 0) index.push(0, b, a)
      else index.push(a - SPOKES, b, a, a - SPOKES, b - SPOKES, b)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(position, 3))
  geometry.setIndex(index)
  return geometry
}

export class WaterView {
  readonly mesh: Mesh
  private readonly time = uniform(0)

  constructor(ground: Ground, medium: Medium, noise: Texture) {
    const material = new MeshBasicNodeMaterial({
      side: DoubleSide,
      transparent: true,
      fog: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
    })
    material.forceSinglePass = true

    const xz = positionLocal.xz.add(cameraPosition.xz).toVar()
    const bed = ground.height(xz).toVar()
    const fade = float(1).sub(smoothstep(90, 260, length(positionLocal.xz)))
    const level = medium.level(xz, bed).mul(fade).toVar()
    material.positionNode = vec3(xz.x, level, xz.y)
    const surface = varying(level)

    material.outputNode = Fn(() => {
      const at = positionWorld.xz.toVar()
      const seabed = ground.height(at).toVar()
      const toEye = cameraPosition.sub(positionWorld).toVar()
      const distance = length(toEye).toVar()
      const view = toEye.div(distance).toVar()
      const ripple = (size: number, x: number, z: number) =>
        texture(noise, at.div(size).add(vec3(x, z, 0).xy.mul(this.time))).rg.sub(0.5)
      const ripples = ripple(3.1, 0.021, 0.034)
        .add(ripple(5.7, -0.018, 0.012))
        .add(ripple(23, 0.004, -0.006))
        .mul(0.16)
      const slope = medium.slope(at, seabed, distance).add(ripples).toVar()
      const up = normalize(vec3(slope.x.negate(), 1, slope.y.negate())).toVar()
      const depth = surface.sub(seabed).toVar()

      // Above: reflected sky and sun over whatever lies below.
      const facing = max(dot(view, up), 0.02)
      const fresnel = float(0.02).add(pow(float(1).sub(facing), 5).mul(0.98)).toVar()
      const bounced = reflect(view.negate(), up).toVar()
      const skyward = normalize(vec3(bounced.x, abs(bounced.y), bounced.z))
      const gloss = mix(float(900), float(160), smoothstep(5, 400, distance))
      const glint = pow(max(dot(skyward, medium.sun), 0), gloss).mul(gloss.mul(0.02)).mul(fresnel)
      const foamNoise = texture(noise, at.div(2.3).add(this.time.mul(0.02))).b
      const foam = smoothstep(0.075, 0.0, depth.add(foamNoise.sub(0.5).mul(0.11))).mul(0.55)
      const cover = mix(fresnel, float(1), foam).toVar()
      const shine = mix(medium.sky(skyward).mul(fresnel), vec3(0.85, 0.88, 0.86), foam).add(glint.mul(vec3(1, 0.93, 0.8)))
      const above = medium.seen(shine.div(cover), positionWorld, positionWorld.y, seabed).mul(cover)

      // Below: a window to the sky, and a mirror of the water outside it.
      const inward = max(dot(view, up.negate()), 0)
      const bent = float(1).sub(float(1.77).mul(float(1).sub(inward.mul(inward))))
      const mirror = mix(float(1), float(0.03), smoothstep(-0.02, 0.22, bent)).toVar()
      const off = bent.sub(0.06).mul(14).toVar()
      const rim = exp(off.mul(off).negate()).mul(0.1)
      const tint = medium.underside(seabed).add(slope.x.add(slope.y).mul(0.25)).add(rim)
      const below = medium.seen(tint, positionWorld, positionWorld.y, seabed).mul(mirror)

      return select(frontFacing, vec4(above, cover), vec4(below, mirror))
    })() as unknown as Node<'vec4'>

    this.mesh = new Mesh(disc(), material)
    this.mesh.frustumCulled = false
  }

  update(time: number): void {
    // Every drift rate above completes whole tiles in 1000 s, so the wrap is invisible.
    this.time.value = time % 1000
  }
}
