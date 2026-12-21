// Where the photos sit on the endless canvas. Everything is in design units, which the hero scales so that a layout's
// frame covers the viewport. The tile is what repeats: a photo leaving one side of it comes back in on the other.

interface CanvasImage {
  src: string
  alt: string
  width: number
  height: number
}

interface Size {
  width: number
  height: number
}

interface Placement {
  x: number // left edge, from the frame's left
  y: number // top edge, from the frame's top
  width: number // the height follows from the slot's ratio
}

type LayoutName = 'landscape' | 'portrait'

interface Slot extends Record<LayoutName, Placement> {
  ratio: number // width / height, the same in both layouts so one crop of the photo serves both
}

interface Layout {
  frame: Size // the part in view at rest
  tile: Size // must be at least the frame plus the largest photo each way, or photos would jump while in view
}

const LAYOUTS: Record<LayoutName, Layout> = {
  landscape: { frame: { width: 2378, height: 1560 }, tile: { width: 3800, height: 2340 } },
  portrait: { frame: { width: 1000, height: 2160 }, tile: { width: 2400, height: 3080 } },
}

const slot = (
  ratio: number,
  landscape: [x: number, y: number, width: number],
  portrait: [x: number, y: number, width: number],
): Slot => {
  const place = ([x, y, width]: [number, number, number]): Placement => ({ x, y, width })

  return { ratio, landscape: place(landscape), portrait: place(portrait) }
}

const WIDE = 3 / 2
const TALL = 2 / 3

// How many slots, from the first, are in view at rest in either layout. The rest are only seen once it moves.
const OPENING_COUNT = 10

// Fraction of the frame each side that photos wrap beyond, as backing away and bending show more of the canvas.
const OVERSCAN = 0.08

const SLOTS: Slot[] = [
  slot(WIDE, [731, -236, 560], [330, -130, 480]),
  slot(TALL, [2043, -60, 264], [690, 330, 300]),
  slot(TALL, [187, 335, 263], [40, 250, 300]),
  slot(WIDE, [1403, 311, 395], [620, 1420, 420]),
  slot(WIDE, [916, 598, 396], [520, 900, 420]),
  slot(WIDE, [1760, 791, 459], [1130, 150, 460]),
  slot(TALL, [455, 951, 263], [40, 1250, 280]),
  slot(287 / 395, [1148, 1087, 287], [380, 1760, 300]),
  slot(TALL, [-31, 1134, 263], [-140, 1850, 260]),
  slot(WIDE, [2156, 1313, 395], [850, 1980, 420]),

  slot(TALL, [480, 1560, 263], [120, 2390, 300]),
  slot(WIDE, [1000, 1660, 396], [560, 2440, 420]),
  slot(WIDE, [1620, 1800, 459], [1080, 2760, 460]),
  slot(WIDE, [0, 1850, 395], [1120, 600, 420]),
  slot(WIDE, [2520, 180, 459], [1760, 180, 460]),
  slot(TALL, [3230, 60, 263], [1650, 590, 300]),
  slot(TALL, [2420, 700, 263], [1180, 1060, 300]),
  slot(WIDE, [2900, 740, 395], [1600, 1230, 420]),
  slot(287 / 395, [3480, 640, 287], [2070, 780, 270]),
  slot(WIDE, [2700, 1230, 560], [1330, 1640, 440]),
  slot(TALL, [3390, 1200, 263], [1860, 1690, 300]),
  slot(TALL, [2420, 1760, 263], [1400, 2160, 300]),
  slot(WIDE, [2880, 1790, 396], [1830, 2290, 420]),
  slot(TALL, [3430, 1790, 263], [1860, 2680, 280]),
]

// The largest photo each way, which is how far past the frame's edge one has to be before it can wrap unseen.
const maxPhoto = (name: LayoutName): Size => ({
  width: Math.max(...SLOTS.map((item) => item[name].width)),
  height: Math.max(...SLOTS.map((item) => item[name].width / item.ratio)),
})

const MAX_PHOTO: Record<LayoutName, Size> = {
  landscape: maxPhoto('landscape'),
  portrait: maxPhoto('portrait'),
}

interface AssignedImage {
  image: CanvasImage
  isRepeat: boolean
}

// Gives each slot the next photo of its own orientation, starting over once they run out. When there are none of one
// orientation, its slots use the other.
const assignImages = (images: CanvasImage[]): AssignedImage[] => {
  if (!images.length) {
    return []
  }

  const wide = images.filter(({ width, height }) => width >= height)
  const tall = images.filter(({ width, height }) => width < height)
  const next = new Map<CanvasImage[], number>()
  const used = new Set<CanvasImage>()

  return SLOTS.flatMap(({ ratio }) => {
    const [own, other] = ratio >= 1 ? [wide, tall] : [tall, wide]
    const pool = own.length ? own : other
    const index = next.get(pool) ?? 0
    const image = pool[index % pool.length]

    if (!image) {
      return []
    }

    const isRepeat = used.has(image)

    next.set(pool, index + 1)
    used.add(image)

    return { image, isRepeat }
  })
}

export { assignImages, LAYOUTS, MAX_PHOTO, OPENING_COUNT, OVERSCAN, SLOTS }
export type { CanvasImage, LayoutName, Placement }
