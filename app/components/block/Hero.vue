<script lang="ts" setup>
import type { Block } from '#storyblok-schema'
import Ec1Svg from '~/assets/svg/ec1.svg?component'
import TheLoftSvg from '~/assets/svg/the-loft.svg?component'

interface Props {
  block: Block<'block_hero'>
}

const { block } = defineProps<Props>()

const container = useTemplateRef('container')

// The image is drawn larger than its cell so the turning box always stays over it, even as it drifts.
const imageScale = 1.6
const imageDrift = 0.06
const cell = useTemplateRef('cell')
const image = useTemplateRef('image')
const { isModalOpen } = useTopLayer()
const imageEl = computed<HTMLElement | null>(() => image.value?.$el ?? null)

// The intro's look is all in the CSS, which this moves between waiting for the image and spinning in, then ends.
const INTRO_WAIT = 1000 // ms to wait for the image to decode before giving up and showing it at rest

const route = useRoute()
const introPhase = shallowRef<'waiting' | 'spinning' | undefined>(block.image?.filename ? 'waiting' : undefined)
const isPaused = computed(() => isModalOpen.value || introPhase.value === 'waiting')

const { clip: imageClip, spinIn } = useBoxTurn(cell, imageEl, {
  shape: [
    [0.3, 0],
    [1, 0],
    [1, 1],
    [0, 1],
    [0, 0.18],
  ],
  scale: imageScale,
  drift: imageDrift,
  surface: container,
  // Nothing of it shows under a modal, and repainting it there would make the modal's frost recompute its blur.
  paused: isPaused,
})

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

const isImageReady = (el: unknown) =>
  Promise.race([
    el instanceof HTMLImageElement
      ? el.decode().then(
          () => true,
          () => false,
        )
      : false,
    wait(INTRO_WAIT).then(() => false),
  ])

onMounted(async () => {
  const canSpin =
    !isVisualEditor(route.query) &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
    (await isImageReady(imageEl.value))

  if (canSpin) {
    spinIn()
  }

  introPhase.value = canSpin ? 'spinning' : undefined
})
</script>

<template>
  <div
    ref="container"
    v-editable="block"
    :data-intro="introPhase"
    class="block-hero relative grid min-h-[calc(100svh-var(--nav-h))] md:min-h-svh motion-safe:touch-pan-y motion-safe:touch-pinch-zoom pb-[calc(var(--app-gutter-outer)*2)] overflow-hidden"
  >
    <div
      class="wrapper grid md:max-w-(--max-w) md:mx-auto grid-cols-[repeat(var(--app-columns),minmax(0,1fr))] content-center md:grid-rows-[minmax(var(--row-min),1fr)_auto_minmax(var(--row-min),1fr)] gap-x-(--app-gutter-inner) gap-y-10 md:gap-y-0"
    >
      <h1 class="sr-only">The Loft EC1</h1>

      <TheLoftSvg
        aria-hidden="true"
        class="block-hero__logo row-start-1 col-start-2 lg:col-start-1 col-end-[-1] self-end justify-self-start w-(--the-loft-w) h-auto fill-current md:mb-(--the-loft-l-offset)"
      />

      <!-- Kept without an image, so the logos and SiteNavigation sit as if the cube were there but invisible. -->
      <div
        class="block-hero__box row-start-2 col-start-6 col-end-8 md:col-start-5 md:col-end-6 lg:col-start-4 lg:col-end-5 justify-self-center w-(--image-w) aspect-square"
      >
        <div
          v-if="block.image?.filename"
          ref="cell"
          class="block-hero__cell relative w-full aspect-square select-none motion-safe:touch-pan-y motion-safe:touch-pinch-zoom motion-safe:pointer-fine:cursor-grab"
          :style="{ '--image-scale': imageScale, '--image-drift': imageDrift, clipPath: imageClip }"
          @animationend="introPhase = introPhase === 'spinning' ? undefined : introPhase"
        >
          <NuxtImg
            ref="image"
            provider="storyblok"
            :src="block.image.filename"
            :alt="block.image.alt ?? ''"
            :width="688"
            :height="688"
            format="avif"
            sizes="sm:43vw md:27vw lg:20vw"
            fetchpriority="high"
            draggable="false"
            class="absolute top-1/2 left-1/2 -translate-1/2 size-[calc((var(--image-scale)+2*var(--image-drift))*100%)] max-w-none object-cover will-change-transform pointer-events-none"
          />
        </div>
      </div>

      <Ec1Svg
        aria-hidden="true"
        class="block-hero__logo row-start-3 col-start-4 md:col-start-3 lg:col-start-2 col-span-1 self-start justify-self-start md:justify-self-end w-(--ec1-w) h-auto mt-(--ec1-offset) fill-current"
      />
    </div>
  </div>
</template>

<style>
@reference "~/assets/css/app.css";

/* On the root while the hero is on the page, for SiteNavigation. The rest of its measurements are in hero.css. */
:root:has(.block-hero) {
  /* The intro's timing, the same as the idle spins, so the logos, scale and SiteNavigation move with the turn. */
  --intro-length: 2040ms;
  --intro-ease: cubic-bezier(0.45, 0, 0.15, 1);
}
</style>

<style scoped>
@reference "~/assets/css/app.css";

.block-hero {
  @variant md {
    --app-columns: var(--hero-columns);
  }
}

/* SiteNavigation's anchor. Not the cell, whose scale would move it. */
.block-hero__box {
  anchor-name: --hero-box;
}

/* The intro, which useBoxTurn's spinIn turns the box for. There's none to wait for when motion is reduced. */
@media (prefers-reduced-motion: no-preference) {
  .block-hero__cell {
    transition: opacity 0.4s --theme(--ease-outQuad);
  }

  .block-hero[data-intro] .block-hero__cell {
    pointer-events: none;
  }

  .block-hero__logo {
    transition:
      opacity var(--intro-length) var(--intro-ease),
      filter var(--intro-length) var(--intro-ease);
  }

  /* Hidden from first paint, so the prerendered resting shape never flashes, until JS moves on or never does. */
  .block-hero[data-intro='waiting'] .block-hero__cell {
    opacity: 0;
    animation: block-hero-reveal 0s 2.5s forwards;
  }

  .block-hero[data-intro='waiting'] .block-hero__logo {
    opacity: 0;
    filter: blur(12px);
    animation: block-hero-reveal 0s 2.5s forwards;
  }

  .block-hero[data-intro='spinning'] .block-hero__cell {
    animation: block-hero-spin-in var(--intro-length) var(--intro-ease);
  }

  @keyframes block-hero-reveal {
    to {
      opacity: 1;
      filter: none;
    }
  }

  @keyframes block-hero-spin-in {
    from {
      opacity: 0;
      scale: 0.5;
    }
  }
}
</style>
