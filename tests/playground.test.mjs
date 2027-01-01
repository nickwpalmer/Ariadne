// Release behaviour of the Playground ribbon (#6).
import test from 'node:test'
import assert from 'node:assert/strict'
import { installBrowserStubs, loadTs } from './helpers/load-ts.mjs'

installBrowserStubs()
const pgm = await loadTs('src/thread/playground.ts')

test('lifting the finger lets the head drift instead of darting back to the middle', () => {
  const W = 390, H = 844, dt = 1 / 60
  const world = pgm.createPlaygroundWorld()
  pgm.initPlaygroundChain(world, W, H)
  world.apples = []
  const pointer = { x: 320, y: 700, active: true, lastMoveTime: 0 }
  let clock = 0
  const step = () => { clock += dt; pointer.lastMoveTime = pointer.active ? clock : pointer.lastMoveTime; pgm.stepPlaygroundWorld(world, dt, W, H, clock, pointer, () => {}) }
  for (let i = 0; i < 240; i++) step()
  const start = { ...world.nodes[0] }
  pointer.active = false
  for (let i = 0; i < 18; i++) step()
  const moved = Math.hypot(world.nodes[0].x - start.x, world.nodes[0].y - start.y)
  assert.ok(moved < 30, `head moved ${moved.toFixed(0)}px in 0.3s after release`)
  for (let i = 0; i < 240; i++) step()
  assert.equal(world.release, undefined)
  assert.ok(Math.hypot(world.nodes[0].x - start.x, world.nodes[0].y - start.y) > 80, 'it still returns to wandering')
})

test('reversing sharply rounds into a turn and still arrives', () => {
  const W = 390, H = 844, dt = 1 / 60
  const world = pgm.createPlaygroundWorld()
  pgm.initPlaygroundChain(world, W, H)
  world.apples = []
  const pointer = { x: 80, y: 700, active: true, lastMoveTime: 0 }
  let clock = 0, last, lastV, hardest = 0, farthest = 0
  const run = (frames) => {
    for (let i = 0; i < frames; i++) {
      clock += dt
      pointer.lastMoveTime = clock
      pgm.stepPlaygroundWorld(world, dt, W, H, clock, pointer, () => {})
      const head = world.nodes[0]
      const v = last && { x: (head.x - last.x) / dt, y: (head.y - last.y) / dt }
      if (v && lastV) hardest = Math.max(hardest, Math.hypot(v.x - lastV.x, v.y - lastV.y) / dt)
      lastV = v
      last = { x: head.x, y: head.y }
      farthest = Math.max(farthest, head.x)
    }
  }
  run(240)
  for (let i = 0; i < 6; i++) { pointer.x = i % 2 ? 80 : 300; run(20) }
  assert.ok(hardest < 6000, `head changed velocity at ${hardest.toFixed(0)}px/s²`)
  farthest = 0
  pointer.x = 300
  run(240)
  assert.ok(farthest - 300 < 15, `overshot by ${(farthest - 300).toFixed(0)}px`)
  assert.ok(Math.abs(world.nodes[0].x - 300) < 4, 'the head still reaches the finger')
})
