import { type Object3D, Group, Mesh, MeshStandardNodeMaterial, Texture } from 'three/webgpu'
import { expect, test, vi } from 'vitest'
import type { Person } from '../people/crowd'
import type { Game } from './game'
import { Response } from './response'

vi.mock('../view/boards', () => ({ rescueBoard: () => new Group() }))

test('the rescue board lies flat on the water, waits through the dive and comes back with the guard', () => {
  const scene = new Group()
  const game = {
    swimmer: { position: { x: 14, z: 0 } },
    stage: { scene, join: (o: Object3D) => scene.add(o), waterAt: () => 0, groundAt: () => -4 },
    site: { info: {} }, company: { crowd: { props: [{ kind: 'tower', x: 0, z: -2.1, yaw: 0 }] } },
  } as unknown as Game
  const team = new Response(game)
  const person = { member: { guard: true }, duty: { stage: 'out', wildlife: { x: 20, y: -3, z: 0 } },
    body: { position: { x: 0, y: 0, z: 0 }, prone: 0 } } as unknown as Person
  const board = scene.children[0]!
  team.launch(person)
  function advance(ticks: number) {
    for (let i = 0; i < ticks; i++) {
      person.body.prone = 0
      team.step()
    }
  }
  advance(120)
  expect(board.rotation.z).toBeCloseTo(0)
  expect(board.position.x).toBeGreaterThan(7)
  advance(450)
  expect(board.position.x).toBeCloseTo(11, 0)
  expect(person.body.position.y).toBeCloseTo(-3)
  team.recall()
  advance(600)
  expect(board.position.x).toBeCloseTo(0)
})

test('replacing a team releases the board and its paint once, leaving other boards alone', () => {
  const scene = new Group()
  const game = {
    stage: { scene, join: (o: Object3D) => scene.add(o), groundAt: () => 0 }, site: { info: {} },
    company: { crowd: { props: [{ kind: 'tower', x: 0, z: 0, yaw: 0 }] } },
  } as unknown as Game
  const team = new Response(game)
  const paint = new Texture()
  const material = new MeshStandardNodeMaterial({ map: paint })
  const fin = new Mesh(undefined, material), plug = new Mesh(undefined, material)
  scene.children[0]!.add(fin, plug)
  const other = new Mesh()
  scene.add(other)
  const owned = [paint, material, fin.geometry, plug.geometry].map(item => vi.spyOn(item, 'dispose'))
  const untouched = vi.spyOn(other.geometry, 'dispose')
  team.dispose()
  team.dispose()
  for (const dispose of owned) expect(dispose).toHaveBeenCalledTimes(1)
  expect(untouched).not.toHaveBeenCalled()
  expect(scene.children).toEqual([other])
})
