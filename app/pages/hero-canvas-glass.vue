<script lang="ts" setup>
import { GLASS_LOOK } from '~/utils/heroCanvas/glass'
import { placeholderImages } from '~/utils/heroCanvas/placeholders'

// A WebGL version of /hero-canvas: a glass cube, turning with the cursor and the photos behind it.
useSeoMeta({
  title: 'Hero canvas: glass',
  themeColor: '#ffffff',
})

const look = structuredClone(GLASS_LOOK) // a copy, for the dev panel to change
</script>

<template>
  <main class="w-full">
    <BlockHeroCanvas
      :images="placeholderImages"
      effect="glass"
      :glass-look="look"
    />

    <DevOnly>
      <DevGlassLook :look="look" />
    </DevOnly>
  </main>
</template>
