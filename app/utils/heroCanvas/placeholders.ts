import type { CanvasImage } from './layout'

// Stand-ins until the hero has real photos: fixed Lorem Picsum IDs, so every load looks the same.
const placeholder = (id: number, isTall: boolean, isColour: boolean): CanvasImage => {
  const [width, height] = isTall ? [800, 1200] : [1200, 800]

  return {
    src: `https://picsum.photos/id/${id}/${width}/${height}${isColour ? '' : '?grayscale'}`,
    alt: '',
    width,
    height,
  }
}

const WIDE_IDS = [36, 42, 60, 96, 3, 30, 39, 48, 76, 101, 1, 21]
const TALL_IDS = [64, 91, 65, 57, 75, 22, 88, 78, 79, 31, 23, 67]
const COLOUR_IDS = new Set([64, 57, 75, 30, 88])

const placeholderImages: CanvasImage[] = [
  ...WIDE_IDS.map((id) => placeholder(id, false, COLOUR_IDS.has(id))),
  ...TALL_IDS.map((id) => placeholder(id, true, COLOUR_IDS.has(id))),
]

export { placeholderImages }
