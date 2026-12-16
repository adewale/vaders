// Assemble one hull before slicing it into the five contiguous hitboxes.
// Each plate has its own horizontal scale to keep the four gun ports
// centred on their firing lanes and the round reactor true to the film.
module.exports = function flagship(brush, turn) {
  const {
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
    ink,
    milk,
    white,
    yellow,
    red,
    orange,
    gold,
  } = brush
  const bone = '#f6f3d9',
    silver = '#bbd0e2',
    steel = '#58678b',
    violet = '#2d3154',
    core = '#fe6a2b'

  function rivet(x, y, r = 3) {
    oval(x, y, r, r, '#30334f', 1.4)
    oval(x - 0.7, y - 1, r * 0.5, r * 0.3, '#c6e8ec')
  }

  function gun(x, y, scaleX, scaleY) {
    place(x, y, scaleX, 0, scaleY)
    outline('M-39 -17 L-34 15 -22 26 22 26 34 15 39 -17Z', steel, 4)
    outline('M-26 -8 L26 -8 21 19 12 24 -12 24 -21 19Z', violet, 3)
    oval(0, 14, 15, 8, red, 4)
    oval(0, 14, 8, 4, orange)
    rect(-15, 1, 30, 3, bone)
    back()
  }

  function tip() {
    place(44, 0, 0.48, 0, 0.45)
    outline('M229 -28 L405 -27 481 -1 455 26 256 40 221 21Z', steel, 6)
    outline('M230 -36 L362 -36 467 -12 486 0 423 4 299 15 233 -1Z', bone, 4)
    paint('M253 -30 L350 -30 464 -6 332 -5Z', silver)
    paint('M254 4 L477 -1 445 19 266 24Z', violet)
    outline('M246 -32 L267 -32 278 27 250 34Z', orange, 3)
    line('M322 -32 L336 -8 396 -7 M358 -29 L373 -12 434 -12 M310 -12 L328 -9', 2.5, steel)
    paint('M304 -6 L433 1 310 6Z', '#72efff')
    for (let n = 0; n < 5; n++) segments([381 + 10 * n, 9, 374 + 10 * n, 16], 4, steel)
    back()
    gun(224, 13, 0.53, 0.49)
  }

  function wing() {
    place(-7, 0, 0.67, 0, 0.33)
    outline('M59 -56 L130 -60 141 -94 176 -94 199 -54 236 -54 256 -34 261 33 221 58 74 47Z', silver, 5)
    paint('M136 -57 L152 -88 171 -88 180 -62Z', bone)
    paint('M169 -89 L195 -54 180 -59Z', steel)
    outline('M77 -60 L231 -57 259 -33 256 -20 86 -6Z', bone, 4)
    paint('M117 -48 L221 -51 249 -30 205 -36 162 -31Z', silver)
    outline('M95 -23 L257 -25 257 20 94 16Z', violet)
    outline('M103 -15 L255 -16 249 -1 103 0Z', ink, 2)
    for (let m = 0; m < 7; m++) rect(117 + 19 * m, -12, 12, 6, m === 3 ? white : '#5abeef')
    outline('M83 5 L253 6 257 24 232 39 95 34Z', silver)
    paint('M106 10 L246 11 231 22 108 18Z', bone)
    for (let m = 0; m < 5; m++) segments([183 + 9 * m, -48, 191 + 9 * m, -34], 4, steel)
    outline('M216 3 L245 3 240 32 210 45Z', steel, 3)
    rivet(229, 14, 6)
    back()
    gun(112, 14, 0.62, 0.54)
  }

  function bridge() {
    place(0, 0, 0.435, 0, 0.315)
    outline(
      'M-115 -55 L-73 -77 -30 -75 -21 -98 21 -98 30 -75 73 -77 115 -55 130 33 93 74 25 68 0 90 -25 68 -93 74 -130 33Z',
      '#d97928',
      6,
    )
    mirror(() => {
      outline('M47 -68 L100 -61 119 -42 121 33 93 59 42 43Z', gold, 4)
      paint('M63 -56 L94 -57 110 -43 113 -21 99 -37 71 -37Z', milk)
      paint('M73 22 L119 11 118 34 92 56 58 46Z', '#af4330')
      for (let i = 0; i < 3; i++) segments([89 + i * 11, -14, 82 + i * 11, 14], 6, ink)
      outline('M71 37 L111 30 97 49 77 54Z', bone, 2.8)
      rivet(94, -29, 4)
    })
    back()
  }

  function reactor() {
    place(0, 0, 0.315)
    oval(0, 0, 84, 84, steel, 6)
    oval(0, 0, 75, 75, silver, 4)
    oval(0, 0, 62, 62, violet, 4)
    for (let i = 0; i < 12; i++) {
      place(0, 0, 1, (i * Math.PI) / 6 + turn)
      outline('M-9 -81 L9 -81 12 -64 6 -59 -7 -59 -11 -65Z', i % 3 ? bone : orange, 2.8)
      rect(-6, -57, 12, 9, '#6aefff')
      back()
    }
    oval(0, 0, 46, 46, '#781e3b', 4)
    oval(0, 0, 39, 39, red, 3)
    oval(0, 0, 31, 31, orange)
    outline('M-36 -8 L-18 -21 20 -21 36 -8 31 7 0 26 -31 7Z', '#251332', 3)
    polygon([-28, -11, -8, -7, 0, 4, 8, -7, 28, -11, 13, 5, 0, 13, -13, 5], yellow)
    oval(0, 0, 8, 8, white)
    glow(0, 0, 87, core, 0.42)
    back()
  }

  place(0, 1.25)
  mirror(tip)
  mirror(wing)
  bridge()
  reactor()
  back()
}
