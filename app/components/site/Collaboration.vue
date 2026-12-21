<script lang="ts" setup>
interface Props {
  text: string
}

const { text } = defineProps<Props>()

const target = useTemplateRef('target')
const { opened, isModalOpen } = useTopLayer()

// Re-adding moves it to the top of the top layer, above any modal opened since.
const raise = () => {
  if (target.value?.matches(':popover-open')) {
    target.value.hidePopover()
  }

  target.value?.showPopover()
}

watch(opened, raise)

// Only up there for a modal, as nothing in the top layer can blend with the page under it.
watch(isModalOpen, (isOpen) => {
  if (!isOpen && target.value?.matches(':popover-open')) {
    target.value.hidePopover()
  }
})

/*
  Hushed while the reader is touching, scrolling or zoomed in, so it isn't in the way of the pages being read.
  Only tracked while a modal is open, which is the only time the CSS applies it.
*/
const isHushed = shallowRef<boolean>(false)

let touches = 0 // fingers currently down

const viewport = shallowRef<VisualViewport | null>(null)

const { start: settleLater, stop: cancelSettle } = useTimeoutFn(
  () => {
    // Still held or zoomed: the next touchend or viewport event restarts the wait.
    if (touches === 0 && (viewport.value?.scale ?? 1) <= 1.01) {
      isHushed.value = false
    }
  },
  600, // ms of stillness before it fades back in; long enough for iOS scroll momentum to finish
  { immediate: false },
)

const hush = () => {
  isHushed.value = true
  settleLater()
}

// Touch events rather than pointer events: a pan fires pointercancel and its pointerup never arrives.
const onTouch = (event: TouchEvent) => {
  touches = event.touches.length
  hush()
}

// Reset as a modal opens or closes.
watch(isModalOpen, () => {
  cancelSettle()
  touches = 0
  isHushed.value = false
})

// Only listened to while a modal is open.
const page = computed(() => (isModalOpen.value ? document : null))

watch(isModalOpen, (isOpen) => {
  viewport.value = isOpen ? window.visualViewport : null
})

// Scroll doesn't bubble, so it's caught on the way down to reach the modal's scroller.
useEventListener(page, 'scroll', hush, { capture: true, passive: true })
useEventListener(page, 'wheel', hush, { passive: true })
useEventListener(page, ['touchstart', 'touchend', 'touchcancel'], onTouch, { passive: true })
// Pinching and panning while zoomed.
useEventListener(viewport, ['resize', 'scroll'], hush, { passive: true })
</script>

<template>
  <p class="sr-only">
    {{ text }}
  </p>

  <!-- A manual popover can go in the top layer, so it stays visible over an open modal. The rest of the time it's in the page. -->
  <p
    ref="target"
    popover="manual"
    aria-hidden="true"
    class="site-collaboration block z-20 font-serif italic text-20 md:text-24 leading-tight text-grey whitespace-pre-line pointer-events-none"
    :data-hushed="isHushed || undefined"
  >
    {{ text }}
  </p>
</template>

<style scoped>
@reference "~/assets/css/app.css";

/*
  Undo the UA popover styles (centred, bordered, padded, Canvas colours) so it rests in the viewport's bottom left. The
  `block` and `z-20` classes keep it on show, above the page, while it isn't open as a popover.
*/
.site-collaboration {
  inset: auto auto var(--app-gutter-outer) var(--app-gutter-outer);
  margin: 0;
  padding: 0;
  border: 0;
  overflow: visible;
  background: transparent;
  /* Exit: matches the modal's backdrop lifting (and fades back in if it closed while hushed). */
  transition:
    opacity 0.8s --theme(--ease-inOutSine),
    color 0.3s --theme(--ease-inOutSine) 0.08s;
}

/*
  The grey is too faint on the modal's white backdrop, so it darkens while one is open (in step with the frost).
  The darker grey still has to read on the PDF's blue pages, so it sits at equal (3:1) contrast against both.
  The opacity here is the slow fade back in once the reader has settled.
*/
:root:has(.ui-modal[open]:not([data-closing])) .site-collaboration {
  color: --theme(--color-grey-mid);
  transition:
    opacity 0.8s --theme(--ease-inOutSine),
    color 0.35s --theme(--ease-outQuint);
}

/*
  Out of the way while the pages are being touched, scrolled or zoomed: quicker than the return, but still a fade.
  A gentle curve, as outQuint drops almost all the opacity in the first few frames and reads as a blink.
*/
:root:has(.ui-modal[open]:not([data-closing])) .site-collaboration[data-hushed] {
  opacity: 0;
  transition:
    opacity 0.5s --theme(--ease-outSine),
    color 0.35s --theme(--ease-outQuint);
}

/*
  Over BlockHeroCanvas it's white with difference blending, like SiteNavigation: black on the canvas, and light over the
  photos. Under a modal's frost that would be lost, so it turns to the usual darker grey, by way of the black it looked.
  Colour doesn't transition between the two, as it would start from the white.
*/
:root:has(.block-hero-canvas) .site-collaboration:not(:popover-open) {
  color: --theme(--color-white);
  mix-blend-mode: difference;
  transition-property: opacity;
}

:root:has(.block-hero-canvas) .site-collaboration:popover-open {
  color: --theme(--color-black);
}

:root:has(.block-hero-canvas):has(.ui-modal[open]:not([data-closing])) .site-collaboration {
  color: --theme(--color-grey-mid);
  transition-property: opacity;
  animation: site-collaboration-colour 0.35s --theme(--ease-outQuint);
}

@keyframes site-collaboration-colour {
  from {
    color: --theme(--color-black);
  }
}

/* Left out of the hero's intro, fading in on its usual transition once it's over. */
:root:has(:is(.block-hero, .block-hero-canvas)[data-intro]) .site-collaboration {
  opacity: 0;
  transition: none;
}

@media (prefers-reduced-motion: reduce) {
  .site-collaboration,
  :root:has(.ui-modal[open]:not([data-closing])) .site-collaboration,
  :root:has(.ui-modal[open]:not([data-closing])) .site-collaboration[data-hushed] {
    transition:
      color 0.3s linear,
      opacity 0.3s linear;
  }
}
</style>
