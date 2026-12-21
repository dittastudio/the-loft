import type { MaybeRefOrGetter, Ref } from 'vue'
import type { Mat3 } from '~/utils/boxTurn/geometry'
import type { GlassLook } from '~/utils/heroCanvas/glass'
import type { CanvasView, Vector } from '~/utils/heroCanvas/motion'
import type { Glass, Scene } from '~/utils/heroCanvas/scene'
import { fromAxisAngle, multiply, smoothstep, toAxisAngle, turn } from '~/utils/boxTurn/geometry'
import { GLASS_LOOK } from '~/utils/heroCanvas/glass'
import { SLOTS } from '~/utils/heroCanvas/layout'
import { approach } from '~/utils/heroCanvas/motion'

export type CanvasEffect = 'print' | 'glass'

const BEND = 0.2 // fraction of a photo's shorter side it would bend by at endless speed
const BEND_SPEED = 0.9 // hero lengths (its longer side) per second at which it's bent by half of that
const BEND_STIFFNESS = 120 // how hard the paper pulls back to flat
const BEND_DAMPING = 15 // how fast it stops flexing, a little under what it takes to never overshoot
const DEVELOP_TIME = 1800 // ms for a photo to come up out of the paper
const LOAD_LIMIT = 2000 // ms to wait for WebGL before settling for plain photos
const TEXTURE_SIZE = { mouse: 1200, touch: 800 } // px, the longest side, kept smaller on phones to save memory

const CUBE_LEAN: Vector = [0.6, 0.5] // radians it turns right and leans forward from its pose with the cursor at the edges of the hero
const CUBE_SWAY = 1.2 // times CUBE_LEAN it tips on top of that, the way it's going, at endless speed
const CUBE_SWAY_SPEED = 0.6 // hero lengths (its longer side) per second at which it tips by half of that
const CUBE_LEAN_STIFFNESS = 70 // how hard it's pulled into its lean
const CUBE_LEAN_DAMPING = 10 // how fast that settles, under what it takes to never overshoot
const CUBE_ROLL = 0.22 // how much it rolls with its own movement, 1 being without slipping
const CUBE_EASE = 120 // ms to get about two thirds of the way to a new roll
const CUBE_FRONT = 6 / 7 // half its side for its front to be as big as the element, being nearer than its middle
const CUBE_FOLLOW = 90 // ms to get about two thirds of the way to the cursor
const CUBE_LINGER = 50 // ms the cursor has to be still before it rolls off. Longer loses more of its speed first
const CUBE_GLIDE = 400 // ms to lose about two thirds of its speed as it rolls off
const CUBE_FADE = { in: 60, out: 150 } // ms to get about two thirds of the way there
const CUBE_HIDDEN = 0.005 // opacity below which it counts as gone
const CUBE_FLAT = 0.3 // radians from square on within which its sides fade out of the glass, so it's a flat shape
const MAX_STEP = 50 // ms, so returning to a background tab doesn't cause a jump

interface CanvasSceneOptions {
  effect?: CanvasEffect
  paused?: MaybeRefOrGetter<boolean>
  cube?: Ref<HTMLElement | null> // how big the glass cube's front is
  glassLook?: GlassLook // read every frame, so it can be changed in place
}

// Draws the photos of `layer` in WebGL on `canvas`, from where useInfiniteCanvas has moved them to. They bend with their
// speed, back away while held, and develop like a print as they load. The glass cube follows the cursor, which rolls and
// tilts it, and is only there while the cursor moves. The elements stay, unseen, as the fallback and for screen readers.
// Nothing here runs until start(), and never with reduced motion.
export default function useCanvasScene(
  container: Ref<HTMLElement | null>,
  canvas: Ref<HTMLCanvasElement | null>,
  layer: Ref<HTMLElement | null>,
  view: CanvasView,
  { effect, paused = false, cube: cubeArea, glassLook = GLASS_LOOK }: CanvasSceneOptions,
) {
  const reducedMotion = usePreferredReducedMotion()
  const isVisible = useElementVisibility(container)
  const isReady = shallowRef<boolean>(false)
  const isActive = computed(() => isReady.value && reducedMotion.value !== 'reduce')

  let scene: Scene | undefined

  const bend: Vector = [0, 0]
  const flex: Vector = [0, 0] // bend per second
  const last: Vector = [0, 0] // how far it had travelled a frame ago
  const cursor: Vector = [0, 0] // px from the top left of the hero
  let sinceMoved = Infinity // ms since the cursor last moved
  const develop = SLOTS.map(() => 0)
  const isLoaded = SLOTS.map(() => false)
  const isShown = SLOTS.map(() => false)
  const waiting: [index: number, source: ImageBitmap][] = [] // for their turn to go to the GPU, one a frame

  const cube = {
    centre: [0, 0] as Vector, // px
    velocity: [0, 0] as Vector, // px per second
    radius: 1, // px, half the element's side
    rotation: turn(0, 0) as Mat3,
    spin: [0, 0] as Vector, // radians per second, leaning forward and turning right
    lean: [0, 0] as Vector,
    leaning: [0, 0] as Vector, // lean per second
    opacity: 0,
  }
  let drawn = '' // what the last frame looked like, to skip the ones that would be the same

  const flexBy = (axis: 0 | 1, velocity: number, speed: number, seconds: number) => {
    const to = effect === 'print' ? (BEND * velocity) / (speed + BEND_SPEED * Math.max(view.width, view.height)) : 0

    flex[axis] += ((to - bend[axis]) * BEND_STIFFNESS - flex[axis] * BEND_DAMPING) * seconds
    bend[axis] += flex[axis] * seconds
  }

  // It trails just behind the cursor, leaning by where it is in the hero and tipping the way it's going. That's over a roll
  // of its own, which only its movement turns. Once the cursor stops it's let go of, and rolls on the way it was going as
  // it fades out. Nothing is returned while it's faded out, so it isn't drawn.
  const moveCube = (step: number): Glass | undefined => {
    const seconds = step / 1000
    const radius = cube.radius * CUBE_FRONT * glassLook.size

    sinceMoved += step

    const isWanted = sinceMoved < CUBE_LINGER

    // Comes back where the cursor is now, rather than flying in from where it was last seen.
    if (isWanted && !cube.opacity) {
      cube.centre = [...cursor]
      cube.velocity = [0, 0]
    }

    const before = cube.centre

    const place = (axis: 0 | 1) =>
      isWanted
        ? approach(before[axis], cursor[axis], step, CUBE_FOLLOW)
        : before[axis] + approach(cube.velocity[axis], 0, step, CUBE_GLIDE) * seconds

    cube.centre = [place(0), place(1)]

    const moved: Vector = [cube.centre[0] - before[0], cube.centre[1] - before[1]]
    const pace = Math.hypot(...moved) + CUBE_SWAY_SPEED * Math.max(view.width, view.height) * seconds
    const middle: Vector = [view.width / 2, view.height / 2]

    if (step) {
      cube.velocity = [moved[0] / seconds, moved[1] / seconds]

      // Going right turns it right, and going down leans it forward.
      const roll = [cube.velocity[1], cube.velocity[0]].map((speed) => (speed * CUBE_ROLL) / radius)

      for (const axis of [0, 1] as const) {
        cube.spin[axis] = approach(cube.spin[axis], roll[axis] ?? 0, step, CUBE_EASE)
      }

      const [x, y] = cube.spin

      cube.rotation = multiply(fromAxisAngle([x * seconds, y * seconds, 0]), cube.rotation)
    }

    for (const axis of [0, 1] as const) {
      const sway = pace ? (moved[axis] / pace) * CUBE_SWAY : 0
      const pull = (cube.centre[axis] / middle[axis] - 1 + sway - cube.lean[axis]) * CUBE_LEAN_STIFFNESS

      cube.leaning[axis] += (pull - cube.leaning[axis] * CUBE_LEAN_DAMPING) * seconds
      cube.lean[axis] += cube.leaning[axis] * seconds
    }

    const { pose, follow } = glassLook
    const lean = turn(pose[0] + cube.lean[0] * CUBE_LEAN[0] * follow, pose[1] + cube.lean[1] * CUBE_LEAN[1] * follow)

    cube.opacity = approach(cube.opacity, isWanted ? 1 : 0, step, isWanted ? CUBE_FADE.in : CUBE_FADE.out)

    if (!isWanted && cube.opacity < CUBE_HIDDEN) {
      cube.opacity = 0
    }

    if (!cube.opacity) {
      return undefined
    }

    const rotation = multiply(lean, cube.rotation)
    const turned = Math.hypot(...toAxisAngle(rotation))

    return {
      centre: cube.centre,
      radius,
      rotation,
      flatness: 1 - smoothstep(Math.min(1, turned / CUBE_FLAT)),
      presence: cube.opacity,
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

    const glass = effect === 'glass' ? moveCube(step) : undefined
    const glassState = glass
      ? [glass.presence, ...glass.centre, ...glass.rotation, ...Object.values(glassLook).flat()]
      : []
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
        cube.radius = cubeArea.value.offsetWidth / 2
      }

      frame(0)
    }
  }

  useResizeObserver(container, fit)

  // Heard on the window, as the navigation sits over the hero but isn't inside it.
  useEventListener(
    'pointermove',
    (event: PointerEvent) => {
      const rect = container.value?.getBoundingClientRect()

      if (!rect || !event.isPrimary) {
        return
      }

      const x = event.clientX - rect.left
      const y = event.clientY - rect.top
      const isInside = x >= 0 && y >= 0 && x <= rect.width && y <= rect.height

      if (isInside && (x !== cursor[0] || y !== cursor[1])) {
        cursor[0] = x
        cursor[1] = y
        sinceMoved = 0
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
