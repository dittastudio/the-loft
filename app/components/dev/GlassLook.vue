<script lang="ts" setup>
import type { GlassLook } from '~/utils/heroCanvas/glass'
import GUI from 'lil-gui'
import { GLASS_LOOK } from '~/utils/heroCanvas/glass'

interface Props {
  look: GlassLook // changed in place, as the cube reads it every frame
}

const { look } = defineProps<Props>()

// Only what's been changed is kept, so new defaults still come through.
const STORAGE_KEY = 'dev-glass-look'

let gui: GUI | undefined

const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

const save = () => {
  const changed = Object.entries(look).filter(([key, value]) => !isSame(value, GLASS_LOOK[key as keyof GlassLook]))

  localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(changed)))
}

const restore = () => {
  try {
    Object.assign(look, JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}'))
  } catch {
    localStorage.removeItem(STORAGE_KEY)
  }
}

const build = () => {
  const panel = new GUI({ title: 'Glass cube' })

  Object.assign(panel.domElement.style, { left: '15px', right: 'auto' }) // clear of the cube

  const shape = panel.addFolder('Shape')
  shape.add(look, 'round', 0, 0.3, 0.001).name('Edge radius')
  shape.add(look, 'size', 0.5, 1.6, 0.01).name('Size')
  shape.add(look.pose, '0', -0.8, 0.8, 0.01).name('Turn')
  shape.add(look.pose, '1', -0.8, 0.8, 0.01).name('Tilt')
  shape.add(look, 'follow', 0, 2, 0.01).name('Follow cursor')

  const edges = panel.addFolder('Edge lines')
  edges.add(look, 'edgeOnLight', 0, 4, 0.01).name('Strength on light')
  edges.add(look, 'edgeOnLightTone', 0, 1, 0.01).name('Tone on light')
  edges.add(look, 'edgeOnDark', 0, 4, 0.01).name('Strength on dark')
  edges.add(look, 'edgeOnDarkTone', 0, 1, 0.01).name('Tone on dark')
  edges.add(look, 'edgeFalloff', 0.1, 3, 0.01).name('Falloff')
  edges.add(look, 'glint', 0, 3, 0.01).name('Glint')

  const glass = panel.addFolder('Glass')
  glass.add(look, 'index', 1.01, 1.7, 0.005).name('Refraction')
  glass.add(look, 'depth', 1, 5, 0.01).name('Photo distance')
  glass.add(look, 'softness', 0.002, 0.15, 0.001).name('Inner softness')
  glass.addColor(look, 'tint').name('Tint')

  const reflections = panel.addFolder('Reflections')
  reflections.add(look, 'reflection', 0, 0.5, 0.005).name('Face on')
  reflections.add(look, 'reflectionEdge', 0, 1, 0.01).name('Side on')
  reflections.add(look, 'reflectionFalloff', 0.5, 8, 0.05).name('Falloff')
  reflections.add(look, 'floor', 0, 1.2, 0.01).name('Floor brightness')
  reflections.add(look, 'sky', 0, 1.2, 0.01).name('Sky brightness')
  reflections.add(look, 'softbox', 0, 2, 0.01).name('Softbox')

  const shadow = panel.addFolder('Shadow')
  shadow.add(look, 'shadow', 0, 0.6, 0.005).name('Opacity')
  shadow.add(look, 'shadowSize', 0.6, 2.4, 0.01).name('Size')
  shadow.add(look, 'shadowDrop', -0.5, 1, 0.01).name('Drop')

  const actions = {
    copy: () => navigator.clipboard.writeText(JSON.stringify(look, null, 2)),
    // Built again, as the sliders hold on to the pose this replaces.
    reset: () => {
      Object.assign(look, structuredClone(GLASS_LOOK))
      localStorage.removeItem(STORAGE_KEY)
      panel.destroy()
      gui = build()
    },
  }

  panel.add(actions, 'copy').name('Copy settings')
  panel.add(actions, 'reset').name('Reset to defaults')
  panel.onChange(save)

  return panel
}

onMounted(() => {
  restore()
  gui = build()
})

onBeforeUnmount(() => gui?.destroy())
</script>

<template>
  <!-- lil-gui adds its own panel to the body. -->
  <span hidden />
</template>
