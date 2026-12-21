import type { Block } from '#storyblok-schema'
import type { StoryblokStory } from '@storyblok/vue'

type BlockTypes = NonNullable<Block<'page'>['blocks']>[number]

// A story with its content typed by the schema, e.g. `StoryData<Block<'page'>>`.
type StoryData<T> = Omit<StoryblokStory, 'content'> & { content: T }

export { BlockTypes, StoryData }
