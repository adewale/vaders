// The film has no diver, weaver or bonus UFO. Keep the game's silhouettes,
// with the same visor, facets, dome and hand-inked rim as the film cast.
module.exports = function specials(brush) {
  const { place, back, mirror, outline, paint, oval, line, polygon, spark, ink, white, milk, yellow } = brush

  function diver(pose) {
    mirror(() => {
      place(30 - 5 * pose, -4 * pose, 1, pose * 0.22)
      outline('M-9 -7 L11 -12 35 -36 33 -10 24 7 0 20 -13 14Z', '#ff5541', 4.2)
      paint('M-1 7 L23 -3 31 -17 23 5 1 17Z', '#a91c46')
      paint('M3 -4 L30 -28 25 -16 29 -18 19 -6Z', '#ffb373')
      line('M12 5 L17 1 M17 6 L22 2', 2)
      back()
    })
    outline('M-43 -6 L-27 -21 -10 -28 0 -23 10 -28 27 -21 43 -6 33 12 16 22 0 43 -16 22 -33 12Z', '#ff623e', 4.6)
    paint('M9 -24 L39 -6 30 10 14 19 0 39 4 10Z', '#bb2141')
    paint('M-35 -9 L-10 -25 13 -15 -17 -13Z', '#ffad6a')
    paint('M-26 -15 L-11 -24 -5 -21 -20 -15Z', milk)
    // A hawk's stare, close above the beak.
    outline('M-42 -12 L-14 -6 0 2 14 -6 42 -12 L34 9 14 14 0 10 -14 14 -34 9Z', '#141328', 3)
    mirror(() => {
      polygon([5, 5, 38, -9, 33, 5, 16, 10], yellow)
      polygon([5, 5, 38, -9, 36, -3, 14, 5], white)
      oval(21, 1.5, 4.4, 5, ink)
    })
    outline('M-15 10 L0 17 15 10 0 33Z', yellow, 2.6)
    paint('M-10 13 L0 18 10 13 0 23Z', white)
  }

  // A hornet: the only two-tone hull, so never taken for a player's ship.
  function weaver(pose) {
    mirror(() => {
      place(29 - 7 * pose, -3 * pose, 1, pose * 0.33)
      outline('M-13 -9 Q19 -11 41 -32 L35 -2 Q29 10 9 13 L-10 8Z', '#8d4fd0', 4)
      paint('M0 4 Q20 2 34 -15 L30 -1 15 8 0 10Z', '#54278c')
      paint('M3 -7 Q20 -10 36 -24 L33 -17 19 -8 26 -11 9 -4Z', '#e3c2ff')
      back()
      place(19, 11, 1, pose * -0.32)
      outline('M-8 2 Q16 5 11 16 Q10 23 23 22 Q0 40 0 17 Q1 10 -8 11Z', '#7a3fb8', 3.6)
      paint('M6 11 Q4 26 17 24 Q2 32 4 13Z', '#e3c2ff')
      back()
    })
    outline('M-43 0 Q-40 -10 -20 -14 L-10 -29 0 -36 10 -29 20 -14 Q40 -10 43 0 L29 17 0 25 -29 17Z', '#ffd83d', 4.6)
    paint('M3 -31 L18 -11 39 0 27 15 0 22 -19 16 6 9Z', '#e8862a')
    paint('M-32 -6 L-17 -13 -8 -27 0 -32 -6 -15 4 -19 -1 -8Z', '#fff3a8')
    paint('M-11 -27 L0 -23 11 -27 15 -20 0 -15 -15 -20Z', '#4b1d6b')
    paint('M-24 13 L0 18 24 13 27 16 0 24 -27 16Z', '#4b1d6b')
    // Compound eyes, all the way round the head.
    mirror(() => {
      oval(22, 0, 18, 11.5, '#4a0d2c', 3, ink, 0.22)
      oval(22, -0.5, 14, 8, '#e8274f', 0, ink, 0.22)
      oval(18, -4, 6, 2.6, '#ffc0b8', 0, ink, 0.1)
      for (const [x, y] of [
        [22, 3],
        [29, 1],
        [28, 5],
      ])
        oval(x, y, 2, 1.6, '#8c1038')
      outline('M1 13 L10 15 L7 27 L1 21Z', milk, 2.3)
    })
  }

  // Give the bonus ship a glass canopy and a chasing row of lights.
  // Only the captor has hooks, a visor and a beam emitter.
  function saucer(frame) {
    outline('M-51 -6 Q-34 -41 0 -39 Q34 -41 51 -6 L65 8 58 16 0 26 -58 16 -65 8Z', '#fa55c6', 4.8)
    paint('M-48 0 Q-35 -39 8 -36 L21 -33 Q-9 -34 -19 -10Z', '#ffccf2')
    paint('M11 -36 Q39 -24 48 -6 L54 3 6 11 26 -10Z', '#992c89')
    outline('M-34 -5 Q0 -60 34 -5Z', '#53f1ff', 3.6)
    paint('M0 -30 Q19 -25 30 -7 L-18 -7 Q6 -10 0 -30Z', '#3970c2')
    oval(-11, -20, 10, 3.6, white, 0, ink, -0.63)
    outline('M-70 9 Q0 -18 70 9 L61 20 Q0 36 -61 20Z', '#ff93df', 4)
    paint('M-64 10 Q0 3 64 10 L58 17 Q0 31 -58 17Z', '#882b8b')
    for (let i = 0; i < 4; i++) {
      const x = (i - 1.5) * 30
      oval(x, 12 - Math.abs(x) * 0.1, 9, 6, i === frame ? yellow : '#342254', 2.6)
      if (i === frame) spark(x, 10, 7)
    }
    line('M-30 22 Q0 27 30 22', 3, milk)
  }

  return { diver, weaver, saucer }
}
