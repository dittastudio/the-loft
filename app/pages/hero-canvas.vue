<script lang="ts" setup>
import { placeholderImages } from '~/utils/heroCanvas/placeholders'

// A proof of concept for the new hero, with placeholder photos and nothing from Storyblok.
useSeoMeta({
  title: 'Hero canvas',
  themeColor: '#ffffff',
})
</script>

<template>
  <main class="w-full">
    <BlockHeroCanvas :images="placeholderImages" />
  </main>
</template>
