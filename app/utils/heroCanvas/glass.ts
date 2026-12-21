import type { Vector } from './motion'

type Colour = [red: number, green: number, blue: number] // each 0 to 1

// How the glass cube looks. Everything but the pose goes to the shader as a uniform of the same name.
interface GlassLook {
  round: number // radius of its edges, in half sides, 0 being sharp
  softness: number // how blurred its far edges are, seen through the glass, in half sides
  index: number // how much it bends light. Real glass is 1.5, but lower keeps what's behind readable
  depth: number // half sides from its middle to the photos behind
  tint: Colour // what white turns to through the full thickness of the glass
  edgeFalloff: number // how the edge lines fade into the faces. Lower is fuller, higher only leaves their middle
  edgeOnLight: number // strength of the edge lines over a light background, which draw the cube over plain white
  edgeOnLightTone: number // their grey, 0 being black
  edgeOnDark: number // strength of the edge lines over a dark background
  edgeOnDarkTone: number // their grey, 1 being white
  glint: number // how brightly the edges catch the softbox
  reflection: number // how much the faces reflect straight on, 0 to 1
  reflectionEdge: number // how much more they reflect side on
  reflectionFalloff: number // how side on they have to be for that. Higher is only the most side on
  floor: number // brightness of the studio it reflects, looking down. This is what darkens the sides and underneath
  sky: number // likewise, looking up
  softbox: number // brightness the light adds to that
  shadow: number // opacity of its shadow on the photos
  shadowSize: number // half sides the shadow reaches from the middle
  shadowDrop: number // half sides the shadow is moved down
  size: number // times the size it's laid out at
  pose: Vector // radians it's turned right and leant forward at rest. At 0 it rests flat, as the shape of its front
  follow: number // how much it leans towards the cursor, 0 being not at all
}

const GLASS_LOOK: GlassLook = {
  round: 0,
  softness: 0.018,
  index: 1.22,
  depth: 1.9,
  tint: [0.96, 0.975, 0.985],
  edgeFalloff: 0.8,
  edgeOnLight: 1.4,
  edgeOnLightTone: 0.42,
  edgeOnDark: 1.6,
  edgeOnDarkTone: 0.95,
  glint: 0.6,
  reflection: 0.04,
  reflectionEdge: 0.6,
  reflectionFalloff: 4,
  floor: 0.84,
  sky: 1,
  softbox: 0.6,
  shadow: 0.1,
  shadowSize: 2.1,
  shadowDrop: 0.45,
  size: 1,
  pose: [0, 0],
  follow: 1,
}

export { GLASS_LOOK }
export type { GlassLook }
