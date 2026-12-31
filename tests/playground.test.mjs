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
