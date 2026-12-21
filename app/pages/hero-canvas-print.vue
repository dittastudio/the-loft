<script lang="ts" setup>
import { placeholderImages } from '~/utils/heroCanvas/placeholders'

// A WebGL version of /hero-canvas: photos that bend like paper, back away when held, and develop as they load.
useSeoMeta({
  title: 'Hero canvas: print',
  themeColor: '#ffffff',
})
</script>

<template>
  <main class="w-full">
    <BlockHeroCanvas
      :images="placeholderImages"
      effect="print"
    />
  </main>
</template>
