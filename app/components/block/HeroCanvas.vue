<script lang="ts" setup>
import type { CanvasEffect } from '~/composables/useCanvasScene'
import type { GlassLook } from '~/utils/heroCanvas/glass'
import type { CanvasImage, Placement } from '~/utils/heroCanvas/layout'
import { assignImages, LAYOUTS, OPENING_COUNT, SLOTS } from '~/utils/heroCanvas/layout'
import Ec1Svg from '~/assets/svg/ec1.svg?component'
import TheLoftSvg from '~/assets/svg/the-loft.svg?component'

interface Props {
  images: CanvasImage[]
  effect?: CanvasEffect // drawn in WebGL, on top of the plain photos
  glassLook?: GlassLook
}

const { images, effect, glassLook } = defineProps<Props>()

const container = useTemplateRef('container')
const layer = useTemplateRef('layer')
const canvas = useTemplateRef('canvas')
const cube = useTemplateRef('cube')
const { isModalOpen } = useTopLayer()

const photos = computed(() => assignImages(images))

// Both layouts are in the CSS variables, so the right one shows from first paint without knowing the screen's shape.
const placementVars = (prefix: string, { x, y, width }: Placement) => ({
  [`--${prefix}-x`]: x,
  [`--${prefix}-y`]: y,
  [`--${prefix}-w`]: width,
})

const slotStyle = (index: number) => {
  const slot = SLOTS[index]

  return (
    slot && { ...placementVars('l', slot.landscape), ...placementVars('p', slot.portrait), aspectRatio: slot.ratio }
  )
}

const frameVars = {
  '--l-frame-w': LAYOUTS.landscape.frame.width,
  '--l-frame-h': LAYOUTS.landscape.frame.height,
  '--p-frame-w': LAYOUTS.portrait.frame.width,
  '--p-frame-h': LAYOUTS.portrait.frame.height,
}

// The intro's look is all in the CSS. This moves it from waiting for JS, to revealing the photos one by one, then ends.
const PHOTO_DELAY = 500 // ms the logos and navigation have to themselves before the first photo
const PHOTO_STAGGER = 90 // ms between photos
const PHOTO_WAIT = 2500 // ms to wait for a photo to load before carrying on without it
const PHOTO_FADE = 900 // ms, the same as --photo-fade

const introPhase = shallowRef<'waiting' | 'revealing' | undefined>('waiting')
const revealed = ref<Set<number>>(new Set())

const isRestLoading = shallowRef<boolean>(false)

// It can be moved as soon as there's a photo to see move.
const isLive = computed(() => !introPhase.value || revealed.value.size > 0)

const { isDragging, view } = useInfiniteCanvas(container, layer, {
  paused: () => isModalOpen.value || !isLive.value,
})

const scene = useCanvasScene(container, canvas, layer, view, {
  effect,
  isDragging,
  paused: isModalOpen,
  cube,
  glassLook,
})
const { isActive: isSceneActive } = scene

const reveal = async (image: HTMLImageElement, index: number) => {
  const isLoaded = (isSceneActive.value ? scene.load(index) : image.decode()).catch(() => undefined)

  await Promise.all([Promise.race([isLoaded, wait(PHOTO_WAIT)]), wait(PHOTO_DELAY + index * PHOTO_STAGGER)])
  revealed.value.add(index)
  scene.show(index)
}

// The rest come in as they load, so one that's late never pops in.
const revealRest = async () => {
  isRestLoading.value = true
  await nextTick() // for them to be set to load

  for (const [index, image] of [...(layer.value?.querySelectorAll('img') ?? [])].entries()) {
    if (index >= OPENING_COUNT) {
      const isLoaded = isSceneActive.value ? scene.load(index) : image.decode()

      scene.show(index)
      isLoaded.catch(() => undefined).then(() => revealed.value.add(index))
    }
  }
}

onMounted(async () => {
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const opening = [...(layer.value?.querySelectorAll('img') ?? [])].slice(0, OPENING_COUNT)

    const hasScene = await scene.start()

    introPhase.value = 'revealing'
    await Promise.all(opening.map(reveal))
    revealRest()
    await wait(hasScene ? scene.developTime : PHOTO_FADE)
  }

  introPhase.value = undefined

  if (!isRestLoading.value) {
    revealRest()
  }
})
</script>

<template>
  <div
    ref="container"
    role="group"
    aria-label="Photos of The Loft. Use the arrow keys to move around them."
    tabindex="0"
    :data-intro="introPhase"
    :data-live="isLive || undefined"
    :data-dragging="isDragging || undefined"
    :data-scene="isSceneActive || undefined"
    class="block-hero-canvas relative h-svh overflow-hidden bg-white select-none outline-black -outline-offset-4 focus-visible:outline-2"
    :style="frameVars"
  >
    <h1 class="sr-only">The Loft EC1</h1>

    <!-- The same grid as BlockHero. It fills the hero from its top left, as the cube is measured from there. It comes
         first so the photos pass over the logos. -->
    <div
      class="block-hero-canvas__grid pointer-events-none absolute inset-0 grid pt-(--nav-h) md:pt-0 pb-[calc(var(--app-gutter-outer)*2)]"
    >
      <div
        class="wrapper grid md:w-full md:max-w-(--max-w) md:mx-auto grid-cols-[repeat(var(--app-columns),minmax(0,1fr))] content-center md:grid-rows-[minmax(0,1fr)_auto_minmax(0,1fr)] gap-x-(--app-gutter-inner) gap-y-10 md:gap-y-0"
      >
        <TheLoftSvg
          aria-hidden="true"
          class="block-hero-canvas__logo row-start-1 col-start-2 lg:col-start-1 col-end-[-1] self-end justify-self-start w-(--the-loft-w) h-auto md:mb-(--the-loft-l-offset)"
        />

        <!-- Only marks out where WebGL draws the glass cube. Kept without one, so the logos stay where they are. -->
        <div
          ref="cube"
          aria-hidden="true"
          class="invisible row-start-2 col-start-6 col-end-8 md:col-start-5 md:col-end-6 lg:col-start-4 lg:col-end-5 justify-self-center w-(--image-w) aspect-square"
        />

        <Ec1Svg
          aria-hidden="true"
          class="block-hero-canvas__logo row-start-3 col-start-4 md:col-start-3 lg:col-start-2 col-span-1 self-start justify-self-start md:justify-self-end w-(--ec1-w) h-auto mt-(--ec1-offset)"
        />
      </div>
    </div>

    <div
      ref="layer"
      class="block-hero-canvas__layer absolute inset-0 pointer-events-none"
    >
      <!-- The outer element is moved by useInfiniteCanvas, so the intro scales the photo inside it. -->
      <div
        v-for="({ image, isRepeat }, index) in photos"
        :key="index"
        class="block-hero-canvas__item will-change-transform"
        :style="slotStyle(index)"
      >
        <!-- The photos out of view wait for the opening ones, then all load so they're ready before they come in. -->
        <img
          :src="image.src"
          :alt="isRepeat ? '' : image.alt"
          :width="image.width"
          :height="image.height"
          :loading="index < OPENING_COUNT || isRestLoading ? 'eager' : 'lazy'"
          :fetchpriority="index < OPENING_COUNT ? 'high' : 'low'"
          :crossorigin="effect ? 'anonymous' : undefined"
          :data-revealed="revealed.has(index) || undefined"
          decoding="async"
          draggable="false"
          class="block-hero-canvas__photo size-full object-cover"
        />
      </div>
    </div>

    <canvas
      v-if="effect"
      ref="canvas"
      aria-hidden="true"
      class="block-hero-canvas__scene pointer-events-none absolute inset-0"
    />
  </div>
</template>

<style>
@reference "~/assets/css/app.css";

/* On the root while this hero is on the page, over the usual brand blue. SiteNavigation fades with the intro too. */
:root:has(.block-hero-canvas) {
  --intro-length: 900ms;
  --intro-ease: --theme(--ease-inOutSine);

  background-color: --theme(--color-white);
}
</style>

<style scoped>
@reference "~/assets/css/app.css";

.block-hero-canvas {
  --photo-fade: 900ms;

  container: hero-canvas / size;
  /* Swipes drag the canvas, leaving only pinching to the browser. */
  touch-action: pinch-zoom;
}

/*
  Placed in design units from the middle of the hero, with --u scaling the layout's frame to cover it. Each takes its
  numbers from the landscape or portrait variables, by the shape of the hero.
*/
.block-hero-canvas__item {
  --x: var(--l-x);
  --y: var(--l-y);
  --w: var(--l-w);
  --frame-w: var(--l-frame-w);
  --frame-h: var(--l-frame-h);

  @container hero-canvas (orientation: portrait) {
    --x: var(--p-x);
    --y: var(--p-y);
    --w: var(--p-w);
    --frame-w: var(--p-frame-w);
    --frame-h: var(--p-frame-h);
  }

  --u: max(100cqw / var(--frame-w), 100cqh / var(--frame-h));

  position: absolute;
  top: calc(50cqh + (var(--y) - var(--frame-h) / 2) * var(--u));
  left: calc(50cqw + (var(--x) - var(--frame-w) / 2) * var(--u));
  width: calc(var(--w) * var(--u));
}

.block-hero-canvas__logo {
  fill: --theme(--color-black);
}

.block-hero-canvas__grid {
  @variant md {
    --app-columns: var(--hero-columns);
    /* This hero can't grow past the screen as BlockHero does, so on short ones ec1 moves up to stay in view. */
    --ec1-offset: min(
      80 * var(--fluid-px),
      50svh - var(--app-gutter-outer) - (var(--hero-col-w) + 2 * var(--app-gutter-inner)) * 1.25 / 2 - var(--ec1-w) *
        var(--ec1-vb-h) / var(--ec1-vb-w)
    );
  }
}

/* WebGL draws the photos instead, once it's ready. They're kept for screen readers, and in case it's lost. */
.block-hero-canvas:not([data-scene]) .block-hero-canvas__scene {
  visibility: hidden;
}

.block-hero-canvas[data-scene] .block-hero-canvas__layer {
  opacity: 0;
}

/* It can't be dragged until the first photo is in. */
.block-hero-canvas[data-live] {
  cursor: grab;

  &[data-dragging] {
    cursor: grabbing;
  }
}

/* The intro: the logos, with SiteNavigation, then the photos. There's none when motion is reduced. */
@media (prefers-reduced-motion: no-preference) {
  .block-hero-canvas__logo {
    transition: opacity var(--intro-length) var(--intro-ease);
  }

  .block-hero-canvas__photo {
    transition:
      opacity var(--photo-fade) --theme(--ease-outCubic),
      scale var(--photo-fade) --theme(--ease-outCubic);
  }

  .block-hero-canvas[data-intro='waiting'] .block-hero-canvas__logo {
    opacity: 0;
  }

  /* Those out of view may still be loading once the intro is over. */
  .block-hero-canvas__photo:not([data-revealed]) {
    opacity: 0;
    scale: 0.92;
  }

  /* Shown anyway if JS never takes over. */
  .block-hero-canvas[data-intro='waiting'] :is(.block-hero-canvas__logo, .block-hero-canvas__photo) {
    animation: block-hero-canvas-reveal 0s 2.5s forwards;
  }

  @keyframes block-hero-canvas-reveal {
    to {
      opacity: 1;
      scale: 1;
    }
  }
}
</style>
