import type { CompactSync, PackedEntity, PackedSegment, PackedSync } from './protocol'
import type { Entity, GameState } from './types'

// One slot per field, including kind. Extra keys would be lost and missing
// fields would turn into null in a JSON array. Keep the original in either case.
function fits(source: object, tuple: readonly unknown[]): boolean {
  return Object.keys(source).length === tuple.length && !tuple.includes(undefined)
}

function packEntity(e: Entity): PackedEntity {
  let tuple: Exclude<PackedEntity, Entity>
  switch (e.kind) {
    case 'alien':
      tuple = ['a', e.id, e.x, e.y, e.type, e.alive, e.row, e.col, e.points, e.entering]
      break
    case 'bullet':
      tuple = ['b', e.id, e.x, e.y, e.ownerId, e.dy]
      break
    case 'barrier': {
      if (!Array.isArray(e.segments)) return e
      const segments: PackedSegment[] = []
      for (const s of e.segments) {
        const segment: PackedSegment = [s.offsetX, s.offsetY, s.health]
        if (!fits(s, segment)) return e
        segments.push(segment)
      }
      tuple = ['s', e.id, e.x, segments]
      break
    }
    case 'ufo':
      tuple = ['u', e.id, e.x, e.y, e.direction, e.alive, e.points]
      break
    default:
      return e
  }
  return fits(e, tuple) ? tuple : e
}

function unpackEntity(e: PackedEntity): Entity {
  if (!Array.isArray(e)) {
    if (!e || typeof e.kind !== 'string') throw new Error('Invalid entity fallback')
    return e
  }
  switch (e[0]) {
    case 'a': {
      if (e.length !== 10) break
      const [, id, x, y, type, alive, row, col, points, entering] = e
      return { kind: 'alien', id, x, y, type, alive, row, col, points, entering }
    }
    case 'b': {
      if (e.length !== 6) break
      const [, id, x, y, ownerId, dy] = e
      return { kind: 'bullet', id, x, y, ownerId, dy }
    }
    case 's': {
      if (e.length !== 4) break
      const [, id, x, rows] = e
      const segments = rows.map((row) => {
        if (!Array.isArray(row) || row.length !== 3) throw new Error('Invalid packed barrier segment')
        const [offsetX, offsetY, health] = row
        return { offsetX, offsetY, health }
      })
      return { kind: 'barrier', id, x, segments }
    }
    case 'u': {
      if (e.length !== 7) break
      const [, id, x, y, direction, alive, points] = e
      return { kind: 'ufo', id, x, y, direction, alive, points }
    }
  }
  throw new Error('Invalid packed entity')
}

export function compactSync(game: GameState): CompactSync {
  const { config: _config, difficulty: _difficulty, ...state } = game
  return { type: 'sync', compact: true, state }
}

export function packSync({ state }: CompactSync): PackedSync {
  return { type: 'sync', compact: true, packed: 1, state: { ...state, entities: state.entities.map(packEntity) } }
}

export function decodeCompactSync(
  msg: CompactSync | PackedSync,
  { config, difficulty }: Pick<GameState, 'config' | 'difficulty'>,
): GameState {
  if (!('packed' in msg)) return { ...msg.state, config, difficulty }
  if (msg.packed !== 1) throw new Error('Unsupported packed sync version')
  return { ...msg.state, config, difficulty, entities: msg.state.entities.map(unpackEntity) }
}
