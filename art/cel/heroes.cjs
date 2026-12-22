// Run "node art/cel/heroes.cjs" with @napi-rs/canvas (0.1.100) available.
// The launch screen shows the cast large, so it gets its own drawings, from
// the same vectors as actors.png but in their natural proportions.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createCanvas } = require('@napi-rs/canvas')
const makeBrush = require('./actorsInk.cjs')
const cast = require('./actorsCast.cjs')
const specials = require('./actorsSpecials.cjs')
const { bounds, liveries } = require('./actorsBounds.cjs')

// Name, drawing, width in pixels. Aliens get both marching poses.
const roster = [
  ['pilot1', 'pilot', 520, 0],
  ['pilot2', 'pilot', 340, 1],
  ['pilot3', 'pilot', 300, 2],
  ['pilot4', 'pilot', 260, 3],
  ['hunter', 'hunter', 560],
  ['crab', 'crab', 400],
  ['octopus', 'octopus', 400],
  ['weaver', 'weaver', 340],
  ['squid', 'squid', 320],
  ['escort', 'escort', 300],
  ['commander', 'commander', 300],
]
const PAD = 12
// The cool key light that keeps dark ink apart from a dark sky.
const RIM = '#5b63b4'
const SHEET = 1200

const cels = roster.flatMap(([name, actor, width, slot]) =>
  (slot === undefined ? [-1, 1] : [1]).map((pose) => {
    const [left, top, right, bottom] = bounds[actor]
    const scale = (width - 2 * PAD) / (right - left)
    return { name, actor, slot, pose, scale, left, top, width, height: Math.ceil((bottom - top) * scale) + 2 * PAD }
  }),
)
let [x, y, row] = [0, 0, 0]
for (const cel of cels) {
  if (x + cel.width > SHEET) [x, y, row] = [0, y + row, 0]
  Object.assign(cel, { x, y })
  x += cel.width
  row = Math.max(row, cel.height)
}

const sheet = createCanvas(SHEET, y + row)
const ctx = sheet.getContext('2d')
const layout = {}
for (const { name, actor, slot, pose, scale, left, top, width, height, x, y } of cels) {
  const large = createCanvas(width * 2, height * 2)
  const context = large.getContext('2d')
  context.scale(2, 2)
  const brush = makeBrush(context)
  brush.place(PAD - left * scale, PAD - top * scale, scale)
  const actors = { ...cast(brush), ...specials(brush) }
  if (slot === undefined) actors[actor](pose)
  else actors.pilot(liveries[slot], pose)
  brush.back()
  const glow = createCanvas(large.width, large.height)
  const light = glow.getContext('2d')
  light.drawImage(large, 0, 0)
  light.globalCompositeOperation = 'source-in'
  light.fillStyle = RIM
  light.fillRect(0, 0, glow.width, glow.height)
  const reach = Math.min(PAD - 4, 1.6 + scale * 0.9)
  for (let i = 0; i < 24; i++) {
    const turn = (i * Math.PI) / 12
    ctx.drawImage(glow, x + Math.cos(turn) * reach, y + Math.sin(turn) * reach, width, height)
  }
  ctx.drawImage(large, x, y, width, height)
  layout[name] = [...(layout[name] ?? []), [x, y, width, height]]
}

const files = {
  'heroes.webp': sheet.toBuffer('image/webp', 88),
  'heroes.json': Buffer.from(`${JSON.stringify(layout)}\n`),
}
for (const [name, data] of Object.entries(files)) {
  const file = path.join(__dirname, name)
  if (process.argv.includes('--check')) assert(data.equals(fs.readFileSync(file)), `Regenerate ${name}`)
  else fs.writeFileSync(file, data)
}
console.log(`${cels.length} cels, ${sheet.width} × ${sheet.height}, ${files['heroes.webp'].length} bytes`)
