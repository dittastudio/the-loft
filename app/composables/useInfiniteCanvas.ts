import type { MaybeRefOrGetter, Ref } from 'vue'
import type { CanvasView, Vector } from '~/utils/heroCanvas/motion'
import { LAYOUTS, MAX_PHOTO, OVERSCAN, SLOTS } from '~/utils/heroCanvas/layout'
import { approach, limit, opposition, panVelocity, wrap } from '~/utils/heroCanvas/motion'

const TOP_SPEED = 0.33 // viewport widths per second with the cursor at an edge
const DEAD_ZONE = 0.12 // fraction of the way from the centre to an edge where the canvas rests
const SPEED_CURVE = 1.5 // 1 builds speed evenly towards the edge, higher keeps it slower for longer
const PAN_EASE = 350 // ms to get about two thirds of the way to a new speed when following the cursor
const BRAKE_EASE = 40 // ms to lose about two thirds of its speed when grabbed, so it's all but still after 100
const GLIDE_EASE = 500 // ms for a thrown canvas to lose about two thirds of its extra speed
const THROW_LIMIT = 1.5 // hero lengths (its longer side) per second, the fastest it can be thrown
const STEER_RETURN = 1200 // ms after a throw for steering that pulls against it to get back to full strength
const HELD_ZOOM = 0.93 // how far the canvas backs away while it's held
const HOLD_EASE = 140 // ms to get about two thirds of the way there
const RELEASE_EASE = 380 // ms, likewise, coming back
const DRIFT: Vector = [-18, -11] // px per second it travels by itself where there's no cursor, until it's first touched
const HOLD_TIME = 80 // ms the pointer has to rest before letting go for it to count as a stop, not a throw
const REST_SPEED = 1 // px per second, below which it counts as stopped
const MAX_STEP = 50 // ms, so returning to a background tab doesn't cause a jump

interface InfiniteCanvasOptions {
  paused?: MaybeRefOrGetter<boolean>
}

// Moves the photos in `layer`, one child per slot, around an endless canvas. A mouse steers it by its distance from the
// centre of `container`, and a mouse or finger can grab it, drag it and throw it. A throw adds to the steering, then fades
// back into it, and it backs away while held. The arrow keys move it too, once it has focus. With reduced motion it only
// ever moves while being dragged, or a key is down.
export default function useInfiniteCanvas(
  container: Ref<HTMLElement | null>,
  layer: Ref<HTMLElement | null>,
  { paused = false }: InfiniteCanvasOptions = {},
) {
  const reducedMotion = usePreferredReducedMotion()
  const canHover = useMediaQuery('(hover: hover)')
  const isVisible = useElementVisibility(container)

  const isReduced = computed(() => reducedMotion.value === 'reduce')
  const isMoving = shallowRef<boolean>(false)
  const isDragging = shallowRef<boolean>(false)

  // Not reactive, as it changes every frame. useCanvasScene reads it to draw from.
  const view: CanvasView = {
    layout: 'landscape',
    width: 0,
    height: 0,
    unit: 0,
    offset: [0, 0],
    zoom: 1,
    travelled: [0, 0],
  }
  const { offset } = view
  const velocity: Vector = [0, 0] // px per second
  let target: Vector = [0, 0] // px per second it's heading for
  let ease = PAN_EASE
  let thrown: Vector = [0, 0] // px per second it was last let go at
  let sinceThrown = STEER_RETURN // ms
  const grabbed: Vector = [0, 0] // px from the middle of the hero to where it's held, or last was
  let hasBeenMoved = false // by hand or key, after which it never drifts again

  const render = () => {
    const children = layer.value?.children

    const { layout, unit } = view

    if (!layer.value || !children || !unit) {
      return
    }

    const { frame, tile } = LAYOUTS[layout]
    const margin = MAX_PHOTO[layout]

    offset[0] %= tile.width
    offset[1] %= tile.height

    layer.value.style.scale = `${view.zoom}`

    // CSS has each photo at its resting place, so this only adds how far it is from there.
    for (const [index, slot] of SLOTS.entries()) {
      const el = children[index]

      if (el instanceof HTMLElement) {
        const { x, y } = slot[layout]
        const dx = wrap(x + offset[0], tile.width, margin.width + frame.width * OVERSCAN) - x
        const dy = wrap(y + offset[1], tile.height, margin.height + frame.height * OVERSCAN) - y

        el.style.transform = `translate3d(${dx * unit}px, ${dy * unit}px, 0)`
      }
    }
  }

  const moveBy = (x: number, y: number) => {
    view.travelled[0] += x
    view.travelled[1] += y
    offset[0] += x / (view.unit * view.zoom)
    offset[1] += y / (view.unit * view.zoom)
    render()
  }

  const headFor = (next: Vector, time: number) => {
    target = next
    ease = time

    if (!isDragging.value && (next[0] || next[1] || velocity[0] || velocity[1])) {
      isMoving.value = true
    }
  }

  // Steering the same way as a throw counts in full, so it settles straight into cruising. Steering against one waits
  // for it to play out, or the canvas would snap back like elastic. A gentle throw holds it back less.
  const steerStrength = () => {
    const force = Math.min(1, Math.hypot(...thrown) / (TOP_SPEED * view.width || 1))
    const returned = Math.min(1, sinceThrown / STEER_RETURN) ** 2

    return 1 - opposition(thrown, target) * force * (1 - returned)
  }

  // Zooms around where it was grabbed, so that stays under the pointer. Whether it still has some way to go.
  const zoomBy = (step: number): boolean => {
    const to = isDragging.value && !isReduced.value ? HELD_ZOOM : 1

    if (view.zoom === to) {
      return false
    }

    const before = view.zoom
    const next = approach(before, to, step, isDragging.value ? HOLD_EASE : RELEASE_EASE)

    view.zoom = Math.abs(next - to) < 0.0002 ? to : next

    for (const axis of [0, 1] as const) {
      offset[axis] += (grabbed[axis] * (1 / view.zoom - 1 / before)) / view.unit
    }

    return true
  }

  const stop = () => {
    view.zoom = 1
    velocity.fill(0)
    target = [0, 0]
    sinceThrown = STEER_RETURN
    isMoving.value = false
  }

  const canRun = computed(() => isMoving.value && isVisible.value && !toValue(paused))

  const { pause, resume } = useRafFn(
    ({ delta }) => {
      const step = Math.min(delta, MAX_STEP)

      const isHeld = isDragging.value
      const isThrown = sinceThrown < STEER_RETURN
      const strength = isHeld ? 0 : steerStrength()
      const time = isHeld ? BRAKE_EASE : isThrown ? GLIDE_EASE : ease

      velocity[0] = approach(velocity[0], target[0] * strength, step, time)
      velocity[1] = approach(velocity[1], target[1] * strength, step, time)
      sinceThrown += step

      // While held, the target is kept for when it's let go.
      const isResting = (isHeld || (!target[0] && !target[1])) && Math.hypot(...velocity) < REST_SPEED

      if (isResting) {
        velocity.fill(0)
      }

      if (!zoomBy(step) && isResting) {
        isMoving.value = false

        return
      }

      moveBy((velocity[0] * step) / 1000, (velocity[1] * step) / 1000)
    },
    { immediate: false },
  )

  watch(canRun, (isRunning) => (isRunning ? resume() : pause()))

  useResizeObserver(container, () => {
    if (!container.value) {
      return
    }

    view.width = container.value.clientWidth
    view.height = container.value.clientHeight
    view.layout = view.height >= view.width ? 'portrait' : 'landscape'

    const { frame } = LAYOUTS[view.layout]

    view.unit = Math.max(view.width / frame.width, view.height / frame.height)
    render()
  })

  // Drifts where there's no cursor to steer with, to show that it moves, until someone moves it themselves. Also starts
  // over if the device changes, such as a tablet gaining a trackpad.
  const reset = () => {
    stop()

    if (!isReduced.value && !canHover.value && !hasBeenMoved) {
      headFor(DRIFT, GLIDE_EASE)
    }
  }

  onMounted(reset)
  watch([isReduced, canHover], reset)

  // Steering. Heard on the window, as the navigation sits over the hero but isn't inside it.
  const onSteer = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse' || isReduced.value || !container.value) {
      return
    }

    const rect = container.value.getBoundingClientRect()
    const x = event.clientX - rect.left - rect.width / 2
    const y = event.clientY - rect.top - rect.height / 2
    const isInside = Math.abs(x) <= rect.width / 2 && Math.abs(y) <= rect.height / 2
    const [vx, vy] = isInside
      ? panVelocity(x, y, rect.width, rect.height, { deadZone: DEAD_ZONE, curve: SPEED_CURVE })
      : [0, 0]
    const top = TOP_SPEED * rect.width

    headFor([vx * top, vy * top], PAN_EASE)
  }

  useEventListener('pointermove', onSteer, { passive: true })

  // Nothing to move on to means the cursor has left the window.
  useEventListener(
    'pointerout',
    (event: PointerEvent) => {
      if (event.pointerType === 'mouse' && !event.relatedTarget && !isReduced.value) {
        headFor([0, 0], PAN_EASE)
      }
    },
    { passive: true },
  )

  // Dragging. The canvas follows the pointer exactly, on top of what's left of its own movement as it brakes.
  const hand: Vector = [0, 0] // px per second
  let pointerId: number | undefined

  const holdAt = (event: PointerEvent) => {
    const rect = container.value?.getBoundingClientRect()

    if (rect) {
      grabbed[0] = event.clientX - rect.left - rect.width / 2
      grabbed[1] = event.clientY - rect.top - rect.height / 2
    }
  }

  let lastX = 0
  let lastY = 0
  let lastTime = 0

  useEventListener(container, 'pointerdown', (event: PointerEvent) => {
    // Control-click opens a menu on a Mac, which would swallow the pointerup.
    if (!event.isPrimary || event.button !== 0 || event.ctrlKey || toValue(paused)) {
      return
    }

    hasBeenMoved = true

    // A mouse is still steering once it lets go, but a finger isn't.
    if (event.pointerType !== 'mouse') {
      target = [0, 0]
    }

    hand.fill(0)
    container.value?.setPointerCapture(event.pointerId)
    pointerId = event.pointerId
    lastX = event.clientX
    lastY = event.clientY
    lastTime = event.timeStamp
    holdAt(event)
    isDragging.value = true
    isMoving.value = true // even from still, as it backs away
  })

  useEventListener(
    container,
    'pointermove',
    (event: PointerEvent) => {
      if (event.pointerId !== pointerId) {
        return
      }

      const x = event.clientX - lastX
      const y = event.clientY - lastY
      const step = Math.max(1, event.timeStamp - lastTime)

      // Averaged over the last few moves, as single ones are too uneven to throw with.
      hand[0] = approach(hand[0], (x / step) * 1000, step, 40)
      hand[1] = approach(hand[1], (y / step) * 1000, step, 40)
      lastX = event.clientX
      lastY = event.clientY
      lastTime = event.timeStamp
      holdAt(event)
      moveBy(x, y)
    },
    { passive: true },
  )

  useEventListener(container, ['pointerup', 'pointercancel'], (event: PointerEvent) => {
    if (event.pointerId !== pointerId) {
      return
    }

    pointerId = undefined
    isDragging.value = false

    if (isReduced.value) {
      stop()

      return
    }

    const isStill = event.type === 'pointercancel' || event.timeStamp - lastTime > HOLD_TIME

    thrown = isStill ? [0, 0] : limit(hand, THROW_LIMIT * Math.max(view.width, view.height))
    velocity[0] += thrown[0]
    velocity[1] += thrown[1]
    sinceThrown = 0
    headFor(target, PAN_EASE)
    isMoving.value = true // even with nowhere to go, as it comes back from backing away
  })

  // The arrow keys, for as long as they're down. They look that way, so the photos go the other, as with the cursor.
  const ARROWS: Record<string, Vector> = {
    ArrowLeft: [1, 0],
    ArrowRight: [-1, 0],
    ArrowUp: [0, 1],
    ArrowDown: [0, -1],
  }
  const pressed = new Set<string>()

  const headForKeys = () => {
    const heading: Vector = [0, 0]

    for (const key of pressed) {
      heading[0] += ARROWS[key]?.[0] ?? 0
      heading[1] += ARROWS[key]?.[1] ?? 0
    }

    const [x, y] = limit(heading, 1)

    sinceThrown = STEER_RETURN
    headFor([x * TOP_SPEED * view.width, y * TOP_SPEED * view.width], BRAKE_EASE)
  }

  useEventListener(container, 'keydown', (event: KeyboardEvent) => {
    if (!ARROWS[event.key] || event.metaKey || event.ctrlKey || event.altKey || toValue(paused)) {
      return
    }

    event.preventDefault() // or it would scroll the page

    if (!event.repeat) {
      hasBeenMoved = true
      pressed.add(event.key)
      headForKeys()
    }
  })

  useEventListener('keyup', (event: KeyboardEvent) => {
    if (pressed.delete(event.key)) {
      headForKeys()
    }
  })

  // The key is let go of somewhere else once focus has moved on.
  const letGo = () => {
    if (pressed.size) {
      pressed.clear()
      headForKeys()
    }
  }

  useEventListener(container, 'blur', letGo)
  useEventListener('blur', letGo)

  return { isDragging, view }
}
