import blueLight from '../../../art/cel/layers/blue-light.webp'
import blueSurface from '../../../art/cel/layers/blue-surface.webp'
import redFront from '../../../art/cel/layers/red-front.webp'
import redPlate from '../../../art/cel/layers/red-sky.webp'
import stationFront from '../../../art/cel/layers/station-front.webp'
import stationLight from '../../../art/cel/layers/station-light.webp'
import stationPlate from '../../../art/cel/layers/station-sky.webp'
import stationSurface from '../../../art/cel/layers/station-surface.webp'
import layout from '../../../art/cel/layers.json'
import bluePlate from '../../../art/cel/sky-blue.webp'

// The living version of the three paintings. A planet turns under fixed light
// and rocks float in front of it. Everything runs in one small WebGL pass.
// art/cel/backdrop.py takes the paintings apart. Without a GPU this module
// steps aside and celBackdrop shows the untouched painting.

export type SkyName = 'blue' | 'red' | 'station'

/** The part of each painting on screen, in painting pixels: left, top, width, height. */
export const SKY_VIEW: Record<SkyName, readonly [number, number, number, number]> = {
  // Keep the sun, the moon's face and the wreck in frame. All show under 2% squash.
  blue: [26, 3, 1590, 935],
  red: [45, 3, 1590, 935],
  station: [62, 3, 1590, 935],
}

type Slot = 'plate' | 'front' | 'surface' | 'light'
const FILES: Record<SkyName, Partial<Record<Slot, string>>> = {
  blue: { plate: bluePlate, surface: blueSurface, light: blueLight },
  red: { plate: redPlate, front: redFront },
  station: { plate: stationPlate, front: stationFront, surface: stationSurface, light: stationLight },
}
const UNIT: Record<Slot, number> = { plate: 0, front: 0, surface: 1, light: 2 }

/** Painting pixels per second at the horizon. Near clouds pass faster. */
const TURN = 3.4

interface Planet {
  cx: number
  cy: number
  r: number
  near: number
  depth: number
  sun: number[]
}
type Sprite = number[]
const planets: Partial<Record<SkyName, Planet>> = layout.planets
const sprites: Partial<Record<SkyName, Sprite[]>> = layout.sprites

const VERTEX = `#version 300 es
in vec2 corner;
uniform vec4 view;   // painting rectangle on screen
uniform vec4 box;    // sprite rectangle in the painting
uniform vec4 pose;   // offset, turn, cable sway
uniform vec2 spot;   // sprite corner in its atlas
out vec2 at;
out vec2 atlas;
void main() {
  vec2 size = box.zw - box.xy;
  vec2 local = (corner - 0.5) * size;
  float c = cos(pose.z), s = sin(pose.z);
  at = box.xy + size * 0.5 + mat2(c, s, -s, c) * local + pose.xy;
  atlas = spot + corner * size;
  vec2 p = (at - view.xy) / view.zw * 2.0 - 1.0;
  gl_Position = vec4(p.x, -p.y, 0.0, 1.0);
}`

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 at;
in vec2 atlas;
uniform sampler2D art;
uniform sampler2D surface;
uniform sampler2D light;
uniform vec4 pose;
uniform vec2 mode;     // 1 sprite or 2 smoothing pass, planet
uniform vec4 globe;    // centre, radius, near
uniform vec4 shine;    // sun, depth, turn
out vec4 colour;
const vec2 SIZE = vec2(${layout.width}.0, ${layout.height}.0);

// Eight bits leave square steps in a nearly black sky. Average each flat
// patch over a wide spiral, then break up the last step with fixed grain.
vec3 night(vec3 paint) {
  if (max(paint.r, max(paint.g, paint.b)) > 0.24) return paint;
  vec3 soft = paint;
  for (int i = 1; i < 17; i++) {
    float turn = float(i) * 2.39996;
    vec3 beside = texture(art, (at + vec2(cos(turn), sin(turn)) * sqrt(float(i)) * 7.0) / SIZE).rgb;
    // A star nearby is not part of the sky's colour.
    soft += clamp(beside, paint - 0.02, paint + 0.02);
  }
  soft /= 17.0;
  vec3 gap = abs(paint - soft);
  return mix(soft, paint, smoothstep(0.012, 0.034, max(gap.r, max(gap.g, gap.b))));
}
float grain() {
  return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
}
void main() {
  if (mode.x > 1.5) {
    colour = vec4(night(texture(art, at / SIZE).rgb) + grain() / 1023.0, 1.0);
    return;
  }
  if (mode.x > 0.5) {
    // Loose cables hang from the hull, so only their lower ends swing.
    float hang = smoothstep(205.0, 335.0, at.y) * step(1470.0, at.x) * pose.w;
    colour = texture(art, (atlas + vec2(hang, 0.0)) / vec2(textureSize(art, 0)));
    return;
  }
  vec3 paint = texture(art, at / SIZE).rgb;
  if (mode.y > 0.5) {
    // Unroll the disc: depth below the limb, and distance along it.
    vec2 from = at - globe.xy;
    float deep = globe.z - length(from);
    float moving = smoothstep(3.0, 19.0, deep) * smoothstep(55.0, 150.0, length((at - shine.xy) * vec2(1.0, 1.8)));
    if (moving > 0.0) {
      float middle = asin((SIZE.x * 0.5 - globe.x) / globe.z);
      float along = (atan(from.x, -from.y) - middle) * globe.z;
      float across = along / (1.0 + deep / globe.w) + ${layout.period / 2}.0 + shine.w;
      float row = min(deep / shine.z, 0.998);
      // Colour is stored as the square root of paint over light.
      vec3 cloud = texture(surface, vec2(across / ${layout.period}.0, row)).rgb;
      cloud *= cloud * ${layout.ratio.toFixed(2)};
      vec2 lamp = vec2(along / (SIZE.x * 1.1) + 0.5, clamp(row, 0.016, 0.984) * 0.5);
      float lit = smoothstep(0.7, 1.3, dot(cloud, vec3(0.299, 0.587, 0.114)));
      cloud *= mix(texture(light, lamp).rgb, texture(light, lamp + vec2(0.0, 0.5)).rgb, lit);
      paint = mix(paint, cloud, moving);
    }
  }
  colour = vec4(paint + grain() / 255.0, 1.0);
}`

interface Stage {
  gl: WebGL2RenderingContext
  uniform: Record<string, WebGLUniformLocation | null>
  textures: Map<string, WebGLTexture>
}

let stage: Stage | null | undefined
let revision = 0
const art = new Map<string, HTMLImageElement>()
const pending = new Map<SkyName, Promise<boolean>>()

function build(canvas: HTMLCanvasElement): Stage | null {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    // A software renderer would fight the game for the processor. The
    // painting stands still there instead.
    failIfMajorPerformanceCaveat: true,
    preserveDrawingBuffer: true,
  })
  if (!gl || gl.isContextLost()) return null
  const program = gl.createProgram()
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type)
    if (!shader) return null
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
  // biome-ignore lint/correctness/useHookAtTopLevel: a WebGL call, not a React hook
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW)
  const corner = gl.getAttribLocation(program, 'corner')
  gl.enableVertexAttribArray(corner)
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0)
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  const uniform: Stage['uniform'] = {}
  for (const name of ['view', 'box', 'pose', 'spot', 'art', 'surface', 'light', 'mode', 'globe', 'shine']) {
    uniform[name] = gl.getUniformLocation(program, name)
  }
  gl.uniform1i(uniform.art, UNIT.plate)
  gl.uniform1i(uniform.surface, UNIT.surface)
  gl.uniform1i(uniform.light, UNIT.light)
  return { gl, uniform, textures: new Map() }
}

function open(): Stage | null {
  if (stage !== undefined) return stage
  stage = null
  if (typeof WebGL2RenderingContext === 'undefined') return null
  const canvas = document.createElement('canvas')
  stage = build(canvas)
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault()
    stage = null
    revision++
  })
  canvas.addEventListener('webglcontextrestored', () => {
    // Start again on a new canvas. Chromium brings this one back able to draw,
    // but copies of it come out blank, which left the game under a black sky.
    stage = undefined
    revision++
  })
  return stage
}

function bind({ gl, textures }: Stage, url: string, slot: Slot): void {
  gl.activeTexture(gl.TEXTURE0 + UNIT[slot])
  const known = textures.get(url)
  if (known) {
    gl.bindTexture(gl.TEXTURE_2D, known)
    return
  }
  const texture = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, slot === 'front')
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, art.get(url) as HTMLImageElement)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, slot === 'surface' ? gl.REPEAT : gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  if (texture) textures.set(url, texture)
}

/**
 * Smooth the night sky once per painting, into ten bits a channel. Where the
 * browser cannot, the painting is used as it is.
 */
function smooth({ gl, uniform, textures }: Stage, url: string): void {
  const source = textures.get(url)
  const texture = gl.createTexture()
  const target = gl.createFramebuffer()
  const { width, height } = layout
  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGB10_A2, width, height)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.bindFramebuffer(gl.FRAMEBUFFER, target)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
  const usable = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
  gl.bindTexture(gl.TEXTURE_2D, source ?? null)
  if (usable && texture) {
    gl.viewport(0, 0, width, height)
    // Upside down on purpose, so its rows match an uploaded image.
    gl.uniform4f(uniform.view, 0, height, width, -height)
    gl.uniform4f(uniform.box, 0, 0, width, height)
    gl.uniform4f(uniform.pose, 0, 0, 0, 0)
    gl.uniform2f(uniform.mode, 2, 0)
    gl.disable(gl.BLEND)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    textures.set(url, texture)
    gl.deleteTexture(source ?? null)
  } else {
    gl.deleteTexture(texture)
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  gl.deleteFramebuffer(target)
}

async function fetchArt(url: string) {
  if (art.has(url)) return
  const image = new Image()
  // In a sandboxed page WebGL only takes images the server shares. Without
  // that permission the load fails here, and the still painting stands in.
  image.crossOrigin = 'anonymous'
  image.src = url
  await image.decode()
  art.set(url, image)
}

/** Resolves to true once the living sky can be drawn. False means use the painting. */
export function preloadSky(name: SkyName): Promise<boolean> {
  if (!open()) return Promise.resolve(false)
  let ready = pending.get(name)
  if (!ready) {
    ready = Promise.all(Object.values(FILES[name]).map(fetchArt)).then(
      () => true,
      () => {
        pending.delete(name)
        return false
      },
    )
    pending.set(name, ready)
  }
  return ready
}

/** False once a graphics reset has taken the living sky away, until the browser gives it back. */
export const skyAlive = (): boolean => !!open()

/** How one floating piece hangs in space: drift x, drift y, turn, cable sway. */
export function spritePose(name: SkyName, index: number, sprite: Sprite, seconds: number, lean: number): number[] {
  const width = sprite[2] - sprite[0]
  if (name === 'station')
    return [lean * (index ? 5 : 8), 0, 0, Math.sin(seconds * 0.7) * 5 + Math.sin(seconds * 0.27) * 3]
  // The ground is far too heavy to float.
  if (width > 1000) return [lean * 5, 0, 0, 0]
  // Big rocks are near: they swing slowly, and move most when you do.
  const near = Math.min(1, width / 150)
  const rate = 0.42 - near * 0.24
  const phase = index * 2.4
  return [
    lean * (4 + near * 9) + Math.sin(seconds * rate * 0.7 + phase) * (1.5 + near * 2),
    Math.sin(seconds * rate + phase * 1.7) * (2.5 + near * 4),
    Math.sin(seconds * rate * 0.6 + phase) * (0.16 - near * 0.12),
    0,
  ]
}

let shown = ''
let copy: HTMLCanvasElement | undefined

/**
 * Paint one frame at the given density. Returns undefined when the painting
 * must stand in. The result is redrawn on every second tick, and shared.
 */
export function drawSky(name: SkyName, tick: number, lean: number, density: number): CanvasImageSource | undefined {
  const now = open()
  const files = FILES[name]
  if (!now || !Object.values(files).every((url) => art.has(url))) return undefined
  const frame = Math.floor(tick / 2)
  const key = [name, frame, density, revision].join()
  if (copy && key === shown) return copy
  const { gl, uniform } = now
  const width = 960 * density
  const height = 576 * density
  if (gl.canvas.width !== width || gl.canvas.height !== height) {
    gl.canvas.width = width
    gl.canvas.height = height
  }
  const plate = files.plate as string
  if (!now.textures.has(plate)) {
    bind(now, plate, 'plate')
    smooth(now, plate)
  }
  gl.viewport(0, 0, width, height)
  const seconds = frame / 15
  const planet = planets[name]
  if (files.surface) bind(now, files.surface, 'surface')
  if (files.light) bind(now, files.light, 'light')
  bind(now, plate, 'plate')
  gl.uniform4fv(uniform.view, SKY_VIEW[name])
  gl.uniform4f(uniform.box, 0, 0, layout.width, layout.height)
  gl.uniform4f(uniform.pose, 0, 0, 0, 0)
  gl.uniform2f(uniform.spot, 0, 0)
  gl.uniform2f(uniform.mode, 0, planet ? 1 : 0)
  if (planet) {
    gl.uniform4f(uniform.globe, planet.cx, planet.cy, planet.r, planet.near)
    gl.uniform4f(uniform.shine, planet.sun[0], planet.sun[1], planet.depth, (seconds * TURN) % layout.period)
  }
  gl.disable(gl.BLEND)
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  if (files.front) {
    bind(now, files.front, 'front')
    gl.enable(gl.BLEND)
    gl.uniform2f(uniform.mode, 1, 0)
    sprites[name]?.forEach((sprite, index) => {
      const [x0, y0, x1, y1, ax, ay] = sprite
      gl.uniform4f(uniform.box, x0, y0, x1, y1)
      gl.uniform4fv(uniform.pose, spritePose(name, index, sprite, seconds, lean))
      gl.uniform2f(uniform.spot, ax, ay)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    })
  }
  if (gl.isContextLost()) return undefined
  // Copy once. The game then reuses an ordinary canvas several times per drawing.
  copy ??= document.createElement('canvas')
  if (copy.width !== width || copy.height !== height) {
    copy.width = width
    copy.height = height
  }
  copy.getContext('2d')?.drawImage(gl.canvas as HTMLCanvasElement, 0, 0)
  shown = key
  return copy
}
