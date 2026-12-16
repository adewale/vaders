// Run "node art/cel/actors.cjs" with @napi-rs/canvas (0.1.100) available
// to Node. Add --check to verify the checked-in PNG without writing it.
// Everything needed from the original film.cjs is here beside the sheet.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createCanvas } = require('@napi-rs/canvas')
const makeBrush = require('./actorsInk.cjs')
const cast = require('./actorsCast.cjs')
const specials = require('./actorsSpecials.cjs')
const flagship = require('./actorsFlagship.cjs')
const layout = require('./actors.json')

const { tileWidth: width, tileHeight: height, columns, rows } = layout
const sheet = createCanvas(width * columns, height * rows)
const output = sheet.getContext('2d')
const used = new Set()

// Local ink bounds [left, top, right, bottom] shared by both poses so
// the face doesn't shift as feet, pincers and wing tips move.
const bounds = {
  squid: [-62, -42, 62, 46],
  crab: [-71, -41, 71, 38],
  octopus: [-64, -39, 64, 38],
  commander: [-66, -42, 66, 39],
  hunter: [-80, -41, 80, 37],
  escort: [-80, -41, 80, 37],
  diver: [-70, -41, 70, 46],
  weaver: [-74, -43, 74, 44],
  splitter: [-69, -34, 69, 34],
  shard: [-30, -34, 34, 34],
  captor: [-68, -42, 68, 43],
  capturing: [-68, -42, 68, 43],
  saucer: [-73, -42, 73, 30],
  pilot: [-63, -58, 63, 45],
}

// Body, shadow and highlight in PlayerSlot order. The first two palettes
// come straight from the film, extended here for magenta and lime.
const liveries = [
  ['#24dfea', '#2278b5', '#95fff6'],
  ['#ffac19', '#bf4727', '#ffe98a'],
  ['#ff55eb', '#a12a94', '#ffbaff'],
  ['#99f424', '#368d46', '#e3ff93'],
]

// Two exact 2:1 reductions average the ink over each output pixel before
// the browser samples it at either 112x64 or 56x32.
function bake(span, draw) {
  const w = width * span
  const canvas = createCanvas(w * 4, height * 4)
  const ctx = canvas.getContext('2d')
  ctx.scale(4, 4)
  draw(makeBrush(ctx))
  const half = createCanvas(w * 2, height * 2)
  half.getContext('2d').drawImage(canvas, 0, 0, w * 2, height * 2)
  const cel = createCanvas(w, height)
  cel.getContext('2d').drawImage(half, 0, 0, w, height)
  return cel
}

// Only internal hull seams should reach a tile boundary. Check the
// assembled hull too, so a misplaced join or empty cut can't ship.
function checkEdges(cel, section) {
  const x = section * width
  const pixels = cel.getContext('2d').getImageData(x, 0, width, height).data
  const alpha = (u, v) => pixels[(v * width + u) * 4 + 3]
  const joinsLeft = x > 0
  const joinsRight = x + width < cel.width
  for (let u = 0; u < width; u++) {
    assert(!alpha(u, 0) && !alpha(u, height - 1), 'Cropped top or bottom')
  }
  for (let v = 0; v < height; v++) {
    if (!joinsLeft) assert.equal(alpha(0, v), 0, 'Cropped left edge')
    if (!joinsRight) assert.equal(alpha(width - 1, v), 0, 'Cropped right edge')
  }
  if (joinsLeft) assert.equal(alpha(0, height / 2), 255, 'Broken left seam')
  if (joinsRight) assert.equal(alpha(width - 1, height / 2), 255, 'Broken right seam')
  assert(
    pixels.some((value, i) => i % 4 === 3 && value === 255),
    'Empty tile',
  )
}

function pack(index, cel, section = 0) {
  assert(index >= 0 && index < columns * rows && !used.has(index), `Bad tile ${index}`)
  checkEdges(cel, section)
  used.add(index)
  const x = (index % columns) * width
  const y = Math.floor(index / columns) * height
  output.drawImage(cel, section * width, 0, width, height, x, y, width, height)
}

function actor(index, name, frame, colors) {
  const [left, top, right, bottom] = bounds[name]
  const cel = bake(1, (brush) => {
    // Reserve a transparent pixel on each side for bilinear sampling.
    const sx = (width - 2) / (right - left)
    const sy = (height - 2) / (bottom - top)
    brush.place(1 - left * sx, 1 - top * sy, sx, 0, sy)
    const actors = { ...cast(brush), ...specials(brush) }
    const pose = frame ? 1 : -1
    if (name === 'pilot') actors.pilot(colors, pose)
    else if (name === 'saucer') actors.saucer(frame)
    else actors[name](pose)
    brush.back()
  })
  pack(index, cel)
}

for (const [name, pair] of Object.entries({ ...layout.aliens, capturing: layout.capturing })) {
  for (const [frame, index] of pair.entries()) actor(index, name, frame)
}
for (const [slot, pair] of layout.pilots.entries()) {
  for (const [frame, index] of pair.entries()) actor(index, 'pilot', frame, liveries[slot])
}
for (const [frame, index] of layout.saucer.entries()) actor(index, 'saucer', frame)

// The gear repeats every quarter turn. All five parts share a single
// drawing space, including the pixels on either side of each join.
for (const [frame, index] of layout.reactor.entries()) {
  const hull = bake(5, (brush) => {
    brush.place(width * 2.5, height / 2)
    flagship(brush, ((Math.PI / 2) * frame) / layout.reactor.length)
    brush.back()
  })
  if (frame === 0) {
    assert.equal(index, layout.flagship[2])
    for (const [col, part] of layout.flagship.entries()) pack(part, hull, col)
  } else {
    pack(index, hull, 2)
  }
}

assert.equal(used.size, columns * rows)
const png = sheet.toBuffer('image/png')
const file = path.join(__dirname, 'actors.png')
if (process.argv.includes('--check')) assert(png.equals(fs.readFileSync(file)), 'Regenerate actors.png')
else fs.writeFileSync(file, png)
console.log(`${used.size} cels, ${sheet.width} × ${sheet.height}, ${png.length} bytes`)
