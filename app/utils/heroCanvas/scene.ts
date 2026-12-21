import type { Mat3 } from '~/utils/boxTurn/geometry'
import type { GlassLook } from './glass'
import type { CanvasView, Vector } from './motion'
import { Mesh, Plane, Program, Renderer, RenderTarget, Texture } from 'ogl'
import { LAYOUTS, MAX_PHOTO, OVERSCAN, SLOTS } from './layout'
import { wrap } from './motion'
import { glassFragment, glassVertex, photoFragment, photoVertex } from './shaders'

const MAX_DPR = 2 // sharper than this costs a lot more to draw for little to see
const SEGMENTS = 20 // across each photo, enough to bend smoothly
const NOT_UNIFORMS = new Set(['size', 'pose', 'follow']) // the parts of GlassLook that useCanvasScene uses

interface Glass {
  centre: Vector // px
  radius: number // px, half the cube's side
  rotation: Mat3
  flatness: number // 0 to 1, as it turns square on, which hides its sides
  presence: number // 0 to 1, as it fades in
}

interface SceneState {
  bend: Vector
  develop: number[] // 0 to 1 for each slot
  glass?: Glass
}

interface Scene {
  resize: (width: number, height: number) => void
  setPhoto: (index: number, source: ImageBitmap) => void
  draw: (view: CanvasView, state: SceneState) => void
  destroy: () => void
}

// Draws the photos of BlockHeroCanvas in WebGL, and only draws: where everything is comes from useCanvasScene. This is
// its own module so OGL is only downloaded when it's needed.
const createScene = (canvas: HTMLCanvasElement, { glassLook }: { glassLook?: GlassLook }): Scene => {
  // See-through where there are no photos, for the logos behind the canvas. Every shader premultiplies its colour.
  const renderer = new Renderer({
    canvas,
    alpha: true,
    premultipliedAlpha: true,
    antialias: true,
    depth: false,
    dpr: Math.min(devicePixelRatio, MAX_DPR),
  })
  const { gl } = renderer
  const uResolution = { value: [1, 1] }
  const uBend = { value: [0, 0] }
  const uZoom = { value: 1 }
  const plane = new Plane(gl, { widthSegments: SEGMENTS, heightSegments: SEGMENTS })

  const photos = SLOTS.map(() => {
    const own = {
      tMap: { value: new Texture(gl, { width: 1, height: 1 }) },
      uCentre: { value: [0, 0] },
      uSize: { value: [1, 1] },
      uCrop: { value: [1, 1] },
      uDevelop: { value: 0 },
    }
    const program = new Program(gl, {
      vertex: photoVertex,
      fragment: photoFragment,
      uniforms: { ...own, uResolution, uBend, uZoom },
      transparent: true,
      cullFace: false,
      depthTest: false,
      depthWrite: false,
    })

    return { own, ratio: 0, mesh: new Mesh(gl, { geometry: plane, program }) }
  })

  // Each setting is a uniform of the same name: round is uRound.
  const lookUniforms = (look: GlassLook) =>
    Object.entries(look)
      .filter(([key]) => !NOT_UNIFORMS.has(key))
      .map(([key, value]) => [`u${key[0]?.toUpperCase()}${key.slice(1)}`, value] as const)

  const createGlass = (look: GlassLook) => {
    const target = new RenderTarget(gl, { depth: false })
    const own = {
      tScene: { value: target.texture },
      uCentre: { value: [0, 0] },
      uRadius: { value: 1 },
      uToCube: { value: [1, 0, 0, 0, 1, 0, 0, 0, 1] },
      uFlatness: { value: 0 },
      uPresence: { value: 0 },
    }
    const settings: Record<string, { value: number | number[] }> = Object.fromEntries(
      lookUniforms(look).map(([name, value]) => [name, { value }]),
    )
    const program = new Program(gl, {
      vertex: glassVertex,
      fragment: glassFragment,
      uniforms: { ...own, ...settings, uResolution },
      transparent: true,
      cullFace: false,
      depthTest: false,
      depthWrite: false,
    })

    const applyLook = () => {
      for (const [name, value] of lookUniforms(look)) {
        const uniform = settings[name]

        if (uniform) {
          uniform.value = value
        }
      }
    }

    return { own, applyLook, target, mesh: new Mesh(gl, { geometry: new Plane(gl), program }) }
  }

  const glass = glassLook ? createGlass(glassLook) : undefined

  const resize = (width: number, height: number) => {
    renderer.setSize(width, height)
    uResolution.value = [width, height]
    glass?.target.setSize(gl.canvas.width, gl.canvas.height)
  }

  const setPhoto = (index: number, source: ImageBitmap) => {
    const photo = photos[index]

    if (!photo) {
      return
    }

    gl.deleteTexture(photo.own.tMap.value.texture)
    photo.own.tMap.value = new Texture(gl, {
      image: source as unknown as HTMLImageElement, // OGL's types leave out bitmaps, which it does take
      width: source.width,
      height: source.height,
      flipY: false,
      generateMipmaps: true,
      minFilter: gl.LINEAR_MIPMAP_LINEAR,
      anisotropy: 4,
    })
    photo.own.tMap.value.update() // sent now rather than when it's first drawn, as the bitmap is closed after this
    photo.ratio = source.width / source.height
  }

  const place = ({ layout, width, height, unit, offset }: CanvasView, develop: number[]) => {
    const { frame, tile } = LAYOUTS[layout]
    const margin = MAX_PHOTO[layout]

    for (const [index, slot] of SLOTS.entries()) {
      const photo = photos[index]

      if (photo) {
        const at = slot[layout]
        const x = wrap(at.x + offset[0], tile.width, margin.width + frame.width * OVERSCAN)
        const y = wrap(at.y + offset[1], tile.height, margin.height + frame.height * OVERSCAN)
        const w = at.width
        const h = at.width / slot.ratio

        photo.own.uCentre.value = [
          width / 2 + (x + w / 2 - frame.width / 2) * unit,
          height / 2 + (y + h / 2 - frame.height / 2) * unit,
        ]
        photo.own.uSize.value = [w * unit, h * unit]
        photo.own.uCrop.value = [Math.min(1, slot.ratio / photo.ratio), Math.min(1, photo.ratio / slot.ratio)]
        photo.own.uDevelop.value = develop[index] ?? 0
      }
    }
  }

  const drawPhotos = (target?: RenderTarget) => {
    // Bound even with nothing to draw, so the first frames are cleared: to white for the glass to look through, or to
    // nothing on the canvas itself.
    const paper = target ? 1 : 0

    renderer.bindFramebuffer(target)
    renderer.setViewport(target?.width ?? gl.canvas.width, target?.height ?? gl.canvas.height)
    gl.clearColor(paper, paper, paper, paper)
    gl.clear(gl.COLOR_BUFFER_BIT)

    for (const { mesh, own, ratio } of photos) {
      if (ratio && own.uDevelop.value > 0) {
        renderer.render({ scene: mesh, target, clear: false })
      }
    }
  }

  const draw = (view: CanvasView, state: SceneState) => {
    uBend.value = state.bend
    uZoom.value = view.zoom
    place(view, state.develop)

    if (glass && state.glass) {
      drawPhotos(glass.target)
    }

    drawPhotos()

    if (glass && state.glass) {
      glass.applyLook()
      glass.own.uCentre.value = state.glass.centre
      glass.own.uRadius.value = state.glass.radius
      glass.own.uToCube.value = state.glass.rotation // row by row, which GLSL reads as columns and so as its inverse
      glass.own.uFlatness.value = state.glass.flatness
      glass.own.uPresence.value = state.glass.presence
      renderer.render({ scene: glass.mesh, clear: false })
    }
  }

  const destroy = () => gl.getExtension('WEBGL_lose_context')?.loseContext()

  return { resize, setPhoto, draw, destroy }
}

export { createScene }
export type { Glass, Scene }
