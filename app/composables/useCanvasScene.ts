import type { MaybeRefOrGetter, Ref } from 'vue'
import type { Mat3, Vec3 } from '~/utils/boxTurn/geometry'
import type { GlassLook } from '~/utils/heroCanvas/glass'
import type { CanvasView, Vector } from '~/utils/heroCanvas/motion'
import type { Glass, Scene } from '~/utils/heroCanvas/scene'
import { fromAxisAngle, multiply, smoothstep, toAxisAngle, transpose, turn } from '~/utils/boxTurn/geometry'
import { GLASS_LOOK } from '~/utils/heroCanvas/glass'
import { SLOTS } from '~/utils/heroCanvas/layout'
import { approach, pastSquare } from '~/utils/heroCanvas/motion'

export type CanvasEffect = 'print' | 'glass'

const BEND = 0.2 // fraction of a photo's shorter side it would bend by at endless speed
const BEND_SPEED = 0.9 // hero lengths (its longer side) per second at which it's bent by half of that
const BEND_STIFFNESS = 120 // how hard the paper pulls back to flat
const BEND_DAMPING = 15 // how fast it stops flexing, a little under what it takes to never overshoot
const DEVELOP_TIME = 1800 // ms for a photo to come up out of the paper
const LOAD_LIMIT = 2000 // ms to wait for WebGL before settling for plain photos
const TEXTURE_SIZE = { mouse: 1200, touch: 800 } // px, the longest side, kept smaller on phones to save memory

const CUBE_LEAN: Vector = [0.6, 0.5] // radians it turns right and leans forward from its pose with the cursor at the edges of the hero
const CUBE_LEAN_STIFFNESS = 70 // how hard it's pulled towards the cursor
const CUBE_LEAN_DAMPING = 10 // how fast that settles, under what it takes to never overshoot
const CUBE_ROLL = 0.22 // how much it rolls with the photos passing behind it, 1 being without slipping
const CUBE_EASE = 260 // ms to get about two thirds of the way to a new roll
const CUBE_LOOSE = 0.05 // hero lengths (its longer side) per second from which it rolls freely, rather than turning back
const CUBE_STIFFNESS = 16 // how hard it's pulled back round to its front once the photos slow down
const CUBE_DAMPING = 6 // how fast that settles
const CUBE_ARRIVE = 1400 // ms to grow and fade in, while it turns round to its front
const CUBE_ARRIVE_FROM = turn(-2.4, 0.9)
const CUBE_FRONT = 6 / 7 // half its side for its front to be as big as the element, being nearer than its middle
const CUBE_FADE = 150 // ms to get about two thirds of the way back once the cursor is off it, which also smooths fading out
const CUBE_RESTED = 0.03 // radians from rest at which it has fully faded out under the cursor
const CUBE_FLAT = 0.3 // radians from square on within which its sides fade out of the glass, so it rests as a flat shape
const MAX_STEP = 50 // ms, so returning to a background tab doesn't cause a jump

interface CanvasSceneOptions {
  effect?: CanvasEffect
  isDragging: Ref<boolean>
  paused?: MaybeRefOrGetter<boolean>
  cube?: Ref<HTMLElement | null> // where the glass cube goes, and how big its front is
  glassLook?: GlassLook // read every frame, so it can be changed in place
}

// Draws the photos of `layer` in WebGL on `canvas`, from where useInfiniteCanvas has moved them to. They bend with their
// speed, back away while held, and develop like a print as they load. The glass cube stays put, turning with the cursor
// and the photos passing behind it. The elements stay, unseen, as the fallback and for
// screen readers. Nothing here runs until start(), and never with reduced motion.
export default function useCanvasScene(
  container: Ref<HTMLElement | null>,
  canvas: Ref<HTMLCanvasElement | null>,
  layer: Ref<HTMLElement | null>,
  view: CanvasView,
  { effect, isDragging, paused = false, cube: cubeArea, glassLook = GLASS_LOOK }: CanvasSceneOptions,
) {
  const reducedMotion = usePreferredReducedMotion()
  const isVisible = useElementVisibility(container)
  const isReady = shallowRef<boolean>(false)
  const isActive = computed(() => isReady.value && reducedMotion.value !== 'reduce')

  let scene: Scene | undefined

  const bend: Vector = [0, 0]
  const flex: Vector = [0, 0] // bend per second
  const last: Vector = [0, 0] // how far it had travelled a frame ago
  const gaze: Vector = [0, 0] // where the cube leans to, 0 over the cube itself and -1 to 1 at the edges of the hero
  const develop = SLOTS.map(() => 0)
  const isLoaded = SLOTS.map(() => false)
  const isShown = SLOTS.map(() => false)
  const waiting: [index: number, source: ImageBitmap][] = [] // for their turn to go to the GPU, one a frame

  const cube = {
    centre: [0, 0] as Vector, // px
    radius: 1, // px, half the element's side
    rotation: CUBE_ARRIVE_FROM as Mat3,
    spin: [0, 0, 0] as Vec3, // radians per second about each axis
    lean: [0, 0] as Vector,
    leaning: [0, 0] as Vector, // lean per second
    arrived: 0,
    isHovered: false,
    furthest: 0, // radians from rest, the most it's been since it was hovered
    remaining: 1, // how much of that it has left to turn, 1 when it isn't hovered
    opacity: 1,
  }
  let drawn = '' // what the last frame looked like, to skip the ones that would be the same

  const flexBy = (axis: 0 | 1, velocity: number, speed: number, seconds: number) => {
    const to = effect === 'print' ? (BEND * velocity) / (speed + BEND_SPEED * Math.max(view.width, view.height)) : 0

    flex[axis] += ((to - bend[axis]) * BEND_STIFFNESS - flex[axis] * BEND_DAMPING) * seconds
    bend[axis] += flex[axis] * seconds
  }

  // With the cursor over it, it fades out as it turns back square on. It comes back and leans towards the cursor once
  // that's past its edge. That's over a slower turn of its own: rolling with the photos while they move, then back to its
  // front, the side with the corner cut off, as they stop.
  const moveCube = (velocity: Vector, speed: number, step: number): Glass => {
    const seconds = step / 1000
    const radius = cube.radius * CUBE_FRONT * glassLook.size
    const loose = smoothstep(Math.min(1, speed / (CUBE_LOOSE * Math.max(view.width, view.height))))
    const home = toAxisAngle(transpose(cube.rotation))
    // The photos going left turn it right, and going up lean it forward, the same way as the cursor sending them there.
    const roll = [(-velocity[1] * CUBE_ROLL) / radius, (-velocity[0] * CUBE_ROLL) / radius, 0] as const

    for (const axis of [0, 1, 2] as const) {
      const rolling = (roll[axis] - cube.spin[axis]) / (CUBE_EASE / 1000)
      const returning = home[axis] * CUBE_STIFFNESS - cube.spin[axis] * CUBE_DAMPING

      cube.spin[axis] += (rolling * loose + returning * (1 - loose)) * seconds
    }

    const [x, y, z] = cube.spin

    cube.rotation = multiply(fromAxisAngle([x * seconds, y * seconds, z * seconds]), cube.rotation)

    for (const axis of [0, 1] as const) {
      const pull = (gaze[axis] - cube.lean[axis]) * CUBE_LEAN_STIFFNESS

      cube.leaning[axis] += (pull - cube.leaning[axis] * CUBE_LEAN_DAMPING) * seconds
      cube.lean[axis] += cube.leaning[axis] * seconds
    }

    const { pose, follow } = glassLook
    const lean = turn(pose[0] + cube.lean[0] * CUBE_LEAN[0] * follow, pose[1] + cube.lean[1] * CUBE_LEAN[1] * follow)

    cube.arrived = Math.min(1, cube.arrived + step / CUBE_ARRIVE)

    // Fades by how much of the way back to rest is left. It only ever goes down, so overshooting doesn't bring it back.
    if (cube.isHovered) {
      const away = Math.max(0, Math.hypot(...home, ...cube.lean) - CUBE_RESTED)

      cube.furthest = Math.max(cube.furthest, away)
      cube.remaining = Math.min(cube.remaining, cube.furthest && away / cube.furthest)
    } else {
      cube.furthest = 0
      cube.remaining = 1
    }

    cube.opacity = approach(cube.opacity, cube.remaining, step, CUBE_FADE)

    const presence = 1 - (1 - cube.arrived) ** 3
    const rotation = multiply(lean, cube.rotation)
    const turned = Math.hypot(...toAxisAngle(rotation))

    return {
      centre: cube.centre,
      radius: radius * (0.5 + presence / 2),
      rotation,
      flatness: 1 - smoothstep(Math.min(1, turned / CUBE_FLAT)),
      presence: presence * cube.opacity,
    }
  }

  const frame = (delta: number) => {
    if (!scene || !view.unit) {
      return
    }

    const step = Math.min(delta, MAX_STEP)
    const seconds = step / 1000
    const { travelled } = view
    const velocity: Vector = delta
      ? [((travelled[0] - last[0]) / delta) * 1000, ((travelled[1] - last[1]) / delta) * 1000]
      : [0, 0]
    const speed = Math.hypot(...velocity)

    if (step) {
      flexBy(0, velocity[0], speed, seconds)
      flexBy(1, velocity[1], speed, seconds)
    }

    last[0] = travelled[0]
    last[1] = travelled[1]

    const next = waiting.shift()

    if (next) {
      scene.setPhoto(...next)
      next[1].close()
      isLoaded[next[0]] = true
    }

    for (const index of SLOTS.keys()) {
      if (isLoaded[index] && isShown[index]) {
        develop[index] = Math.min(1, (develop[index] ?? 0) + step / DEVELOP_TIME)
      }
    }

    const glass = effect === 'glass' ? moveCube(velocity, speed, step) : undefined
    const glassState = glass ? [glass.presence, ...glass.rotation, ...Object.values(glassLook).flat()] : []
    const look = [...view.offset, view.zoom, ...bend, ...develop, ...glassState].map((value) => value.toFixed(4)).join()

    if (look !== drawn || !step) {
      drawn = look
      scene.draw(view, { bend, develop, glass })
    }
  }

  const { pause, resume } = useRafFn(({ delta }) => frame(delta), { immediate: false })

  watch(
    () => isActive.value && isVisible.value && !toValue(paused),
    (isRunning) => (isRunning ? resume() : pause()),
  )

  // Drawn again straight away, as resizing clears it. useInfiniteCanvas measures first, as it's called first.
  const fit = () => {
    if (scene && view.width) {
      scene.resize(view.width, view.height)

      if (cubeArea?.value) {
        const { offsetLeft, offsetTop, offsetWidth } = cubeArea.value

        cube.radius = offsetWidth / 2
        cube.centre = [offsetLeft + cube.radius, offsetTop + cube.radius]
      }

      frame(0)
    }
  }

  useResizeObserver(container, fit)

  const onPoint = (event: PointerEvent) => {
    const rect = container.value?.getBoundingClientRect()

    if (rect) {
      const x = event.clientX - rect.left
      const y = event.clientY - rect.top

      ;[gaze[0], gaze[1]] = pastSquare(x, y, cube.centre, cube.radius * glassLook.size, rect.width, rect.height)
      cube.isHovered = event.pointerType === 'mouse' && !gaze[0] && !gaze[1]
    }
  }

  useEventListener(['pointerdown', 'pointermove'], onPoint, { passive: true })

  // The cube stops leaning once the cursor has left the window, or the finger the screen.
  useEventListener(
    'pointerout',
    (event: PointerEvent) => {
      if (event.pointerType === 'mouse' && !event.relatedTarget && !isDragging.value) {
        gaze.fill(0)
        cube.isHovered = false
      }
    },
    { passive: true },
  )

  useEventListener(
    ['pointerup', 'pointercancel'],
    (event: PointerEvent) => {
      const { clientX: x, clientY: y } = event
      const isOutside = x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight

      if (event.pointerType !== 'mouse' || isOutside) {
        gaze.fill(0)
        cube.isHovered = false
      }
    },
    { passive: true },
  )

  // The plain photos take over if the browser takes the GPU back.
  useEventListener(canvas, 'webglcontextlost', () => {
    isReady.value = false
  })

  // Whether it's drawing. If not, the plain photos are what there is.
  const start = async (): Promise<boolean> => {
    if (!effect || !canvas.value || !document.createElement('canvas').getContext('webgl2')) {
      return false
    }

    const loaded = await Promise.race([import('~/utils/heroCanvas/scene'), wait(LOAD_LIMIT)]).catch(() => undefined)

    if (!loaded || !canvas.value) {
      return false
    }

    try {
      scene = (loaded as typeof import('~/utils/heroCanvas/scene')).createScene(canvas.value, {
        glassLook: effect === 'glass' ? glassLook : undefined,
      })
    } catch {
      return false
    }

    last[0] = view.travelled[0]
    last[1] = view.travelled[1]
    isReady.value = true
    fit()

    return true
  }

  // Resolves once a photo is ready to be shown.
  const load = async (index: number) => {
    const image = layer.value?.querySelectorAll('img')[index]

    if (!image) {
      return
    }

    await image.decode()

    const longest = Math.max(image.naturalWidth, image.naturalHeight)
    const limit = window.matchMedia('(hover: hover)').matches ? TEXTURE_SIZE.mouse : TEXTURE_SIZE.touch
    const scale = Math.min(1, limit / longest)

    waiting.push([
      index,
      await createImageBitmap(image, {
        resizeWidth: Math.round(image.naturalWidth * scale),
        resizeHeight: Math.round(image.naturalHeight * scale),
        resizeQuality: 'high',
      }),
    ])
  }

  // Starts a photo developing, or has it start as soon as it's loaded.
  const show = (index: number) => {
    isShown[index] = true
  }

  onBeforeUnmount(() => {
    pause()
    isReady.value = false
    scene?.destroy()
    scene = undefined
  })

  return { isActive, start, load, show, developTime: DEVELOP_TIME }
}
