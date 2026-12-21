import type { SitemapUrlInput } from '#sitemap/types'
import { createApiClient } from '@storyblok/api-client'

export default defineSitemapEventHandler(async () => {
  const config = useRuntimeConfig().public

  const storyblokApi = createApiClient({
    accessToken: config.STORYBLOK_TOKEN,
    region: 'eu',
  })

  try {
    const pages: SitemapUrlInput[] = []

    const stories = storyblokApi.stories.iterate({
      query: {
        version: 'published',
        per_page: 100,
        excluding_slugs: 'settings',
        excluding_fields: 'blocks,seo_title,seo_description,seo_image',
      },
    })

    for await (const story of stories) {
      pages.push({
        loc: story.slug === 'home' ? '/' : `/${story.full_slug}`,
        lastmod: story.updated_at ?? undefined,
        _sitemap: 'pages',
      })
    }

    return pages
  } catch (error: any) {
    throw createError({
      statusCode: 500,
      statusMessage: `Failed to fetch sitemap data: ${error.message}`,
      fatal: true,
    })
  }
})
