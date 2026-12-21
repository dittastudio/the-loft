import type { LayoutName } from './layout'

type Vector = [x: number, y: number]

// Where the canvas is, and how it fits the hero.
interface CanvasView {
  layout: LayoutName
  width: number // px
  height: number // px
  unit: number // px per design unit, the same as --u in BlockHeroCanvas
  offset: Vector // design units travelled, so a resize keeps its place
  zoom: number // 1 at rest, less when it has backed away
  travelled: Vector // px moved in all, leaving out what zooming moves
}

// Repeats a position every `tile`, kept between -margin and tile - margin so the jump back happens out of view.
const wrap = (position: number, tile: number, margin: number): number =>
  ((((position + margin) % tile) + tile) % tile) - margin

// Moves `from` towards `to`, covering the same ground in the same time at any frame rate. `time` is how long, in ms, it
// takes to close about two thirds of the gap.
const approach = (from: number, to: number, step: number, time: number): number =>
  to + (from - to) * Math.exp(-step / time)

interface PanOptions {
  deadZone: number // fraction of the way from the centre to an edge where nothing moves
  curve: number // 1 is an even build-up in speed, higher keeps it slow for longer before the edge
}

// How fast to travel for a cursor at `x`, `y` from the centre of a box, as a fraction of the top speed on each axis.
// It points away from the cursor, and is fastest at whichever edge is nearest.
const panVelocity = (x: number, y: number, width: number, height: number, { deadZone, curve }: PanOptions): Vector => {
  const reach = Math.min(1, Math.max(Math.abs(x) / (width / 2), Math.abs(y) / (height / 2)))
  const length = Math.hypot(x, y)

  if (reach <= deadZone || length === 0) {
    return [0, 0]
  }

  const speed = ((reach - deadZone) / (1 - deadZone)) ** curve

  return [(-x / length) * speed, (-y / length) * speed]
}

// How far `x`, `y` is past a square reaching `radius` from `centre`, from -1 to 1 at the edges of a box. It's 0 anywhere
// over the square, and builds up from its edge along the line from its centre, so it never jumps.
const pastSquare = (x: number, y: number, centre: Vector, radius: number, width: number, height: number): Vector => {
  const dx = x - centre[0]
  const dy = y - centre[1]
  const reach = Math.max(Math.abs(dx), Math.abs(dy))

  if (reach <= radius) {
    return [0, 0]
  }

  const past = (d: number, middle: number, size: number) => {
    const room = Math.max(1, (d < 0 ? middle : size - middle) - radius)

    return Math.max(-1, Math.min(1, (d * (1 - radius / reach)) / room))
  }

  return [past(dx, centre[0], width), past(dy, centre[1], height)]
}

// Shortens a vector to `max` if it's longer, keeping its direction.
const limit = ([x, y]: Vector, max: number): Vector => {
  const scale = Math.min(1, max / (Math.hypot(x, y) || 1))

  return [x * scale, y * scale]
}

// How much `b` pulls against `a`: 0 when they point the same way, or either is still, up to 1 from a right angle onwards.
const opposition = (a: Vector, b: Vector): number => {
  const lengths = Math.hypot(...a) * Math.hypot(...b)

  return lengths ? 1 - Math.max(0, (a[0] * b[0] + a[1] * b[1]) / lengths) : 0
}

export { approach, limit, opposition, panVelocity, pastSquare, wrap }
export type { CanvasView, Vector }
