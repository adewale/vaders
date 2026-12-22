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
  // The headroom keeps the bonus ship clear of the score line above it.
  saucer: [-73, -66, 73, 30],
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

module.exports = { bounds, liveries }
