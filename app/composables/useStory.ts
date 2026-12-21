import type { LivePreviewOptions, StoryblokStoryQuery } from '@storyblok/vue'
import type { LocationQuery } from 'vue-router'
import type { StoryData } from '~/types/app'

type UseAsyncDataOptions = Omit<Parameters<typeof useAsyncStoryblok>[1], 'api' | 'bridge'>

export async function useStory<T>(
  slug: string = '',
  api: StoryblokStoryQuery = {},
  bridge: LivePreviewOptions = {},
  options: UseAsyncDataOptions = {},
  query?: LocationQuery,
) {
  const config = useRuntimeConfig()
  const resolvedQuery = query ?? useRoute().query
  const isPublished = config.public.STORYBLOK_VERSION === 'published'

  // The API client 404s on a leading slash.
  const { story, error } = await useAsyncStoryblok(storyblokSlug(slug).replace(/^\/+/, ''), {
    api: {
      version: isPublished ? 'published' : 'draft',
      from_release:
        typeof resolvedQuery?._storyblok_release === 'string' ? resolvedQuery?._storyblok_release : undefined,
      ...api,
    },
    bridge: {
      resolveLinks: 'url',
      preventClicks: true,
      ...bridge,
    },
    transform: (input) => {
      return input
    },
    deep: true,
    ...options,
  })

  if (error.value) {
    throw createError({
      statusCode: error.value.status || 404,
      statusMessage: `Page not found${slug ? ` for: ${slug}` : ''}`,
      fatal: true,
      cause: error.value,
    })
  }

  return story as ComputedRef<StoryData<T>>
}
