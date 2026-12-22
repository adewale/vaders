// Vector paths from film.cjs in their original local coordinates.
// The wing and tentacle hinges travel slightly to keep a constant span
// at the two extremes of the film's marching cycle (-1 and +1).
module.exports = function cast(brush) {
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
    spark,
    visor,
    ink,
    milk,
    white,
    yellow,
    red,
    gold,
  } = brush

  // Faces. Each crew has its own, readable at the size of a thumbnail.
  const socket = '#141328'

  // The front row: one slit, with a light that sweeps from side to side.
  function scanner(pose) {
    outline('M-47 -8 Q0 -14 47 -8 L40 11 Q0 19 -40 11Z', socket, 3)
    paint('M-41 -4 L41 -4 35 8 Q0 14 -35 8Z', '#a3163a')
    oval(pose * 17, 3, 18, 7, '#ff7a2c')
    oval(pose * 17, 3, 13, 5.6, yellow)
    oval(pose * 17, 3, 7, 3.8, white)
    outline('M-50 -14 L-14 -10 0 -5 14 -10 50 -14 L46 -6 L15 -3 0 2 -15 -3 -46 -6Z', '#ff6a55', 2.4)
  }

  // The crabs: two round eyes, looking where they march, under heavy lids.
  function goggles(pose) {
    for (const side of [-1, 1]) {
      oval(side * 18, -1, 17, 14.5, socket, 3)
      oval(side * 18, 0, 13, 11, milk)
      oval(side * 18 + pose * 4.5, 2, 5.6, 6.6, ink)
      oval(side * 18 + pose * 4.5 - 2, -0.5, 2, 2.2, white)
    }
    mirror(() => {
      outline('M1 1 L2 -12 32 -20 39 -10 20 -7Z', '#f08a1c', 2.8)
      paint('M4 -10 L31 -18 34 -14 8 -7Z', '#ffe762')
    })
  }

  // The octopuses: one great eye.
  function cyclops(pose) {
    oval(0, -3, 29, 17.5, socket, 3)
    oval(0, -2, 24, 13.5, milk)
    oval(pose * 8, -2, 11.5, 12.5, '#ff7a2c')
    oval(pose * 8, -2, 6, 8, ink)
    oval(pose * 8 - 4, -7, 3.4, 3, white)
    outline('M-31 -7 Q0 -33 31 -7 Q0 -17 -31 -7Z', '#2fb56b', 2.6)
    paint('M-22 -12 Q-8 -21 6 -20 Q-8 -17 -20 -11Z', '#b6ff85')
  }

  function snarl() {
    outline('M-42 -13 L-15 -9 0 -2 15 -9 42 -13 L34 9 13 13 0 9 -13 13 -34 9Z', socket, 3)
    mirror(() => {
      paint('M7 3 Q18 -8 38 -9 Q34 6 19 8 Q11 8 7 3Z', yellow)
      paint('M24 -8 L28 -1 24 7 20 -1Z', ink)
      outline('M4 12 L22 9 14 29Z', milk, 2.4)
    })
  }

  function helm() {
    outline('M0 -38 L8 -22 0 -12 -8 -22Z', '#ffcf4a', 3)
    paint('M0 -32 L3 -22 0 -17Z', white)
    outline('M-38 -11 Q0 -23 38 -11 L34 9 15 22 0 32 -15 22 -34 9Z', '#cbc8ff', 3)
    paint('M4 -15 L35 -9 31 8 14 20 0 29 0 -4Z', '#8f8be0')
    outline('M-31 -7 Q0 -13 31 -7 L27 4 6 6 5 21 0 25 -5 21 -6 6 -27 4Z', socket, 2)
    mirror(() => polygon([9, -5, 26, -5, 23, 1, 10, 2], '#ff6b7d'))
    mirror(() => line('M13 11 L20 9 M12 16 L17 14', 2, '#3a2fa0'))
  }

  // The captor: a pair of rings that open and close as it hums.
  function trance(pose) {
    outline('M-42 -19 Q0 -27 42 -19 L36 1 Q0 7 -36 1Z', socket, 3)
    mirror(() => {
      const r = 1 + 0.12 * pose
      oval(19, -10, 13.5, 10, milk)
      oval(19, -10, 9.6 * r, 7.2 * r, '#8a3fd6')
      oval(19, -10, 6 * r, 4.6 * r, milk)
      oval(19, -10, 2.8, 2.3, ink)
    })
  }

  function squid(pose) {
    mirror(() => {
      place(15, 12, 1, 0.12 + 0.24 * pose)
      outline('M0 -3 L13 4 L25 18 L22 26 L12 28 L12 21 L-4 8Z', '#e53942', 3.6)
      paint('M1 1 L11 3 23 19 14 18Z', '#ff9563')
      paint('M15 20 L23 19 21 25 14 26Z', '#a31e47')
      back()
      place(34, 6, 1, -pose * 0.24)
      outline('M0 -5 Q20 4 20 17 L14 23 L5 17 L9 12 L-8 7Z', '#f95045', 3.5)
      paint('M0 -3 Q16 4 18 14 Q14 6 8 6Z', milk)
      back()
    })
    outline('M-59 6 Q-56 -15 -14 -35 Q0 -43 14 -35 Q55 -15 59 6 L54 16 L36 11 L0 19 L-36 11 L-54 16Z', '#ff4844', 5)
    paint('M7 -35 Q45 -15 56 5 L53 12 L38 8 L0 16 L-51 6 L-27 -1 L28 -6Z', '#ac2445')
    paint('M-53 -1 Q-42 -18 -8 -35 L6 -35 Q-3 -33 -13 -18 L-8 -21 L-13 -14 L-36 -12Z', '#ff9071')
    paint('M-46 -9 Q-30 -25 -6 -34 L-18 -25 -15 -25 -30 -16Z', milk)
    paint('M-3 -37 L7 -31 12 -15 -2 -17Z', '#ffce79')
    scanner(pose)
    mirror(() => {
      line('M46 -4 L52 3 M43 -2 L48 5', 1.9, '#681e37')
      paint('M-46 9 L-53 11 -54 5Z', '#ff7e42')
    })
    spark(-26, -24, 3.5)
  }

  function crab(pose) {
    mirror(() => {
      place(21, -13, 1, 0.23 * pose)
      outline('M-3 1 L7 -19 L11 -19 L4 4Z', gold, 2.7)
      oval(10, -19, 5, 5, yellow, 2.8)
      back()
      place(34, 1, 1, -pose * 0.29)
      outline('M-10 8 L15 12 17 -5 28 -11 26 16 19 23 -12 19Z', '#e76b1a', 3.8)
      place(21, -5, 1, 0.4 * pose)
      outline('M-9 15 Q-18 0 -10 -17 L-4 -9 -1 1 L5 -19 13 -26 Q17 -2 9 9 L4 15Z', '#ffb71b', 3.6)
      paint('M-8 10 Q-14 -4 -10 -12 L-6 0 L1 6 L10 -9 9 4 4 11Z', '#ec6926')
      paint('M3 0 L8 -17 12 -22 11 -14Z', milk)
      back()
      back()
      for (let i = 0; i < 2; i++) {
        place(11 + i * 19, 13, 1, pose * (i ? 0.43 : -0.31))
        outline('M-7 -3 L6 -2 L13 13 L10 20 L-1 18 L2 13Z', '#fa9219', 3.6)
        paint('M0 0 L5 1 11 13 6 11Z', yellow)
        back()
      }
    })
    outline('M-48 -8 L-33 -22 Q0 -28 33 -22 L48 -8 38 15 25 20 -25 20 -38 15Z', '#ffbe1d', 4.5)
    paint('M10 -23 L32 -20 L45 -7 L35 14 24 17 -26 17 -37 10 22 6 16 -12Z', '#d96123')
    paint('M-44 -9 L-32 -20 Q-13 -25 27 -21 L14 -15 -30 -12Z', '#ffe762')
    paint('M-35 -16 L-26 -21 -5 -21 -17 -17Z', white)
    goggles(pose)
    mirror(() => {
      paint('M27 9 L39 6 L33 14 22 15Z', '#ffdb4e')
      line('M36 -13 L40 -7', 2.5, '#fffbcb')
    })
    polygon([-9, 12, 1, 14, 10, 12, 6, 20, -5, 20], gold, 2)
  }

  function octopus(pose) {
    mirror(() => {
      for (let i = 0; i < 3; i++) {
        place(10 + i * (16 + 2.5 * pose), 7, 1, (i === 1 ? -0.33 : 0.3) * pose + (i - 1) * -0.17)
        outline('M-8 -5 L9 -3 C7 7 4 12 9 15 Q17 14 16 22 Q11 31 0 25 Q-10 21 -8 -5', '#28c482', 3.6)
        paint('M-6 1 L1 5 Q-3 20 11 21 Q-3 28 -6 14Z', '#137277')
        paint('M3 3 L7 1 Q3 13 10 16 Q1 17 3 3Z', '#b2ff8f')
        oval(11, 20, 4, 3, '#aaff96', 1.6)
        back()
      }
    })
    outline(
      'M-55 -3 C-54 -27 -36 -36 0 -36 C36 -36 54 -27 55 -3 C55 12 43 18 34 14 Q0 20 -34 14 C-43 18 -55 12 -55 -3Z',
      '#58e776',
      4.8,
    )
    paint('M10 -34 Q50 -32 53 -5 Q55 16 35 12 Q8 18 -32 11 L-47 4 25 2 Q43 -19 10 -34Z', '#128176')
    paint('M-52 -4 Q-49 -33 -3 -33 Q-26 -26 -29 -14 L-45 -10Z', '#b6ff85')
    oval(-28, -24, 12, 3.4, white, 0, ink, -0.34)
    oval(-12, -28, 3.7, 2.1, white)
    cyclops(pose)
    paint('M-40 7 Q-1 16 36 8 Q30 15 -10 14Z', '#4cce67')
    mirror(() => {
      line('M44 -3 L48 -5 M44 3 L49 1', 2, '#173952')
    })
  }

  function commander(pose) {
    mirror(() => {
      place(34, 5 - 2 * pose, 1, pose * 0.26)
      outline('M-12 -8 L12 -7 24 13 22 29 6 26 1 17 -14 18Z', '#fc8526')
      paint('M6 5 L16 10 20 24 9 20Z', '#ffdc5b')
      back()
    })
    outline(
      'M-57 -10 L-63 -33 -51 -35 -35 -18 -26 -38 -16 -39 0 -22 16 -39 26 -38 35 -18 51 -35 63 -33 57 -10 59 18 40 13 20 25 -20 25 -40 13 -59 18Z',
      '#ffba23',
      4.8,
    )
    paint('M-54 -9 L57 -8 55 13 40 8 18 21 -18 21 -49 8Z', '#df5623')
    mirror(() => {
      paint('M10 -17 L19 -35 24 -35 18 -16 35 -15 53 -31 59 -30 53 -12Z', milk)
      paint('M28 14 L53 6 42 14 34 13 24 22Z', yellow)
    })
    visor(0, 2, 1.12, true)
    outline('M0 -34 L12 -17 0 -2 -12 -17Z', red, 2.7)
    paint('M0 -30 L7 -17 -6 -18Z', white)
    spark(0, -18, 6)
  }

  // One bat hull, two crews. The hunter bares its teeth. Its escort is a
  // knight in a closed helm, with a crest where the hunter has antennae.
  function hunter(pose, guard) {
    const base = guard ? '#6f6cf5' : '#fb417d',
      shade = guard ? '#3a2fa0' : '#a52a60',
      lit = guard ? '#cbc8ff' : '#ffacb0'
    mirror(() => {
      place(25 + 5 * pose, -7, 1, pose * 0.2)
      outline('M-6 0 Q19 -12 28 -24 Q41 -14 47 12 L53 27 22 17 11 29 -4 24Z', base, 4.2)
      paint('M14 3 L28 -20 34 -9 20 3 46 20 17 13 9 25Z', shade)
      paint('M0 -1 L26 -21 16 -6 39 -10 20 5Z', lit)
      line('M27 0 L36 7 M29 -6 L39 3', 2.2)
      back()
      if (guard) return
      place(26, -9, 1, 0.19 * pose)
      outline('M-10 -1 L10 -23 18 -24 6 -6Z', shade, 2.9)
      oval(15, -23, 4.8, 4.8, base, 2.4)
      back()
    })
    outline('M-45 -6 Q-33 -25 0 -27 Q33 -25 45 -6 L32 12 13 17 0 34 -13 17 -32 12Z', base, 4.5)
    paint('M9 -24 L36 -10 40 -5 31 8 11 14 0 30 -3 7Z', shade)
    paint('M-37 -9 Q-21 -26 11 -23 L21 -15 -1 -16 -22 -10Z', lit)
    if (guard) helm()
    else snarl()
  }

  function splitter(pose) {
    outline('M-21 -6 L21 -6 21 8 -21 8Z', '#d891ff', 3)
    oval(0, 0, 7, 7, yellow, 2)
    mirror(() => {
      place(35, 0)
      shard(pose)
      back()
    })
  }

  // One of the splitter’s two independently hinged lenses.
  function shard(pose) {
    place(0, 0, 1, 0.22 * pose)
    outline('M-27 -4 L-4 -30 8 -30 31 -4 31 5 7 30 -3 29 -27 4Z', '#c784ff', 4.8)
    paint('M-22 4 L-2 17 25 -4 28 4 7 27 -2 26Z', '#6842ad')
    paint('M-23 -4 L-2 -27 8 -27 16 -17 4 -20 -17 0Z', '#fad8ff')
    outline('M-15 0 L3 -15 18 0 2 16Z', '#3b174e', 3.5)
    oval(1, 0, 9, 5, white, 0, null, 0.4)
    back()
  }

  function captor(pose, open = false) {
    mirror(() => {
      place(39, 6, 1, -pose * 0.32)
      outline('M0 -13 L17 2 21 18 5 35 -1 29 8 17 -8 10Z', '#b266e4', 3.8)
      paint('M7 0 L15 6 17 17 6 30 11 16Z', '#f4c3ff')
      back()
    })
    outline('M-51 -6 Q-34 -41 0 -39 Q34 -41 51 -6 L65 8 58 16 0 26 -58 16 -65 8Z', '#aa65ef', 4.8)
    paint('M-48 0 Q-35 -39 8 -36 L21 -33 Q-9 -34 -19 -10Z', '#edbfff')
    paint('M11 -36 Q39 -24 48 -6 L54 3 6 11 26 -10Z', '#783ab9')
    paint('M-30 -26 Q-18 -35 -2 -34 L-12 -28Z', white)
    trance(pose)
    outline('M-65 8 Q0 -4 65 8 L62 16 Q0 31 -62 16Z', '#daafff', 3.8)
    paint('M-60 10 L0 13 59 9 55 15 9 22 -51 16Z', '#7142b4')
    for (let i = -2; i <= 2; i++)
      oval(i * 22, 12 - Math.abs(i) * 1.2, 5, 3, open ? white : i === Math.round(pose * 2) ? yellow : '#ff7ffb', 1.6)
    oval(0, 22, 25, 6, open ? white : '#fd62f9', 3)
    if (open) glow(0, 21, 51, '#ff59f9', 0.85, 0.36)
  }

  // Long exhaust trails are drawn separately by the game.
  function pilot([base, shade, lit], pose) {
    mirror(() => {
      outline('M9 15 L17 -12 46 7 58 12 61 31 27 26 17 36 5 30Z', milk, 4)
      paint('M17 2 L35 10 56 18 58 28 26 22 13 30Z', shade)
      paint('M17 -6 L54 15 35 14 39 19 24 13 32 23 14 15Z', base)
      outline('M43 8 L51 -10 L54 -8 56 17 47 17Z', base, 2.8)
      paint('M49 0 L51 -6 L51 12 46 12Z', lit)
      outline('M14 16 L24 -16 30 -12 38 25 33 35 18 35Z', base, 3.3)
      paint('M24 -12 L24 24 18 25Z', lit)
      paint('M27 -9 L36 25 29 33 25 31 28 21Z', shade)
      outline('M17 25 L35 25 33 36 18 36Z', '#434157', 2.8)
      rect(19, 31, 14, 4, pose > 0 ? white : lit)
      for (let j = 0; j < 3; j++) segments([23, 10 + j * 4, 30, 10 + j * 4], 1.6)
    })
    outline('M0 -55 Q11 -49 15 -16 L25 17 14 35 0 42 -14 35 -25 17 -15 -16 Q-11 -49 0 -55Z', milk, 4.5)
    paint('M0 -53 Q10 -42 12 -11 L22 16 13 32 0 39 -7 35 3 16 4 -26Z', '#a1acc5')
    paint('M-16 -7 L-7 -34 0 -42 11 -22 15 -9 21 16 12 30 -14 30 -21 17Z', base)
    paint('M2 -37 L13 -10 19 15 8 27 3 23Z', shade)
    outline('M0 -31 C-11 -30 -14 -11 -11 0 L-6 10 6 10 11 0 C14 -11 10 -30 0 -31Z', '#19223d', 3.7)
    paint('M-10 -5 Q-10 -29 1 -28 Q8 -26 9 -17 L2 -11 4 -18Z', '#3483ac')
    paint('M-9 -8 Q-8 -24 0 -26 L3 -25 -2 -18 1 -19Z', white)
    paint('M0 9 L12 18 L10 24 0 16 -10 24 -12 18Z', milk)
    line('M-8 30 L0 34 8 30', 2.5)
    spark(-6, -21, pose > 0 ? 5.2 : 2.2)
  }

  return {
    squid,
    crab,
    octopus,
    commander,
    hunter: (pose) => hunter(pose, false),
    escort: (pose) => hunter(pose, true),
    splitter,
    shard,
    captor,
    capturing: (pose) => captor(pose, true),
    pilot,
  }
}
