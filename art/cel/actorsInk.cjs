// Shared drawing primitives and colours from the original film.cjs cels.
const { Path2D } = require('@napi-rs/canvas')

const ink = '#100e25'
const milk = '#fff8db'
const white = '#fffef1'

module.exports = function brush(ctx) {
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'

  function place(x, y, scale = 1, angle = 0, scaleY = scale) {
    ctx.save()
    ctx.translate(x, y)
    if (angle) ctx.rotate(angle)
    ctx.scale(scale, scaleY)
  }

  function back() {
    ctx.restore()
  }

  function mirror(draw) {
    for (const side of [-1, 1]) {
      place(0, 0, side, 0, 1)
      draw()
      back()
    }
  }

  function rect(x, y, width, height, color) {
    ctx.fillStyle = color
    ctx.fillRect(x, y, width, height)
  }

  function paint(shape, color, width = 0, stroke = ink) {
    const path = typeof shape === 'string' ? new Path2D(shape) : shape
    if (color) {
      ctx.fillStyle = color
      ctx.fill(path)
    }
    if (width) {
      ctx.lineWidth = width
      ctx.strokeStyle = stroke
      ctx.stroke(path)
    }
  }

  function outline(path, color, width = 4) {
    paint(path, color, width)
  }

  function line(path, width = 2, color = ink) {
    paint(path, null, width, color)
  }

  function polygon(points, color, width = 0, stroke = ink) {
    const path = new Path2D()
    path.moveTo(points[0], points[1])
    for (let i = 2; i < points.length; i += 2) path.lineTo(points[i], points[i + 1])
    if (color) path.closePath()
    paint(path, color, width, stroke)
  }

  function segments(points, width = 2, color = ink) {
    polygon(points, null, width, color)
  }

  function oval(x, y, rx, ry, color, width = 0, stroke = ink, angle = 0) {
    const path = new Path2D()
    path.ellipse(x, y, rx, ry, angle, 0, Math.PI * 2)
    paint(path, color, width, stroke)
  }

  function glow(x, y, radius, color, opacity, stretch = 1) {
    place(x, y, 1, 0, stretch)
    ctx.globalAlpha *= opacity
    ctx.globalCompositeOperation = 'lighter'
    const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, radius)
    gradient.addColorStop(0, color)
    gradient.addColorStop(0.24, `${color}96`)
    gradient.addColorStop(1, `${color}00`)
    rect(-radius, -radius, radius * 2, radius * 2, gradient)
    back()
  }

  function spark(x, y, radius) {
    place(x, y, radius)
    polygon([-1, 0, -0.24, -0.24, 0, -1.45, 0.24, -0.24, 1, 0, 0.24, 0.24, 0, 1.45, -0.24, 0.24], white)
    back()
  }

  function visor(x, y, scale, angry = false) {
    place(x, y, scale)
    outline('M-43 -10 Q-24 -14 0 -12 Q24 -14 43 -10 L37 9 Q0 15 -37 9Z', '#141328', 3)
    paint('M-39 -8 Q-4 -13 40 -8 L17 -6 L-30 4 L-37 4Z', '#42304b')
    mirror(() => {
      const f = angry ? 5 : 1
      polygon([9, -6 + f, 32, -7, 29, 5, 10, 6], milk)
      polygon([10, -6 + f, 32, -7, 30, -4, 11, -3 + f * 0.8], white)
    })
    back()
  }

  return {
    place,
    back,
    mirror,
    rect,
    paint,
    outline,
    line,
    polygon,
    segments,
    oval,
    glow,
    spark,
    visor,
    ink,
    milk,
    white,
    yellow: '#ffeb62',
    orange: '#ff8638',
    red: '#ee3d37',
    gold: '#ffbe27',
  }
}
