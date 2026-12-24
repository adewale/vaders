// Encounter simulation. Only mutate the reducer's private next-state copy.
// All clocks and flight paths are part of the snapshot, including on rejoin.
import {
  batteryPorts,
  BEAM_TICKS,
  chapterWave,
  COMMIT_TICKS,
  DIVE_TICKS,
  flightPoint,
  RETURN_TICKS,
  TRACK_TICKS,
  weavePoint,
} from '../../../shared/chapter'
import {
  type AlienEntity,
  type AlienRole,
  type ChapterNotice,
  type Flight,
  type GameState,
  type Player,
  type ServerEvent,
  type ScaledConfig,
  type HitCause,
  createAlienFormation,
  HITBOX,
  LAYOUT,
} from '../../../shared/types'

const CENTRE = Math.floor(LAYOUT.ALIEN_WIDTH / 2)
export const WARNING = 22
export const CHARGE_TICKS = 15
export const CAPTIVITY = 300
export const DISRUPTION = 90
export const INTERCEPT_BONUS = 50
// At least one whole ship must fit between two hulls. Three safe
// positions give a little room to stop when using held movement.
const PASSAGE = LAYOUT.ALIEN_WIDTH + LAYOUT.PLAYER_WIDTH
const FLANK = PASSAGE + 2
// An alien touches a ship when it reaches the hull. Wing tips may brush past.
const CONTACT = CENTRE + HITBOX.PLAYER_HALF_WIDTH + 1

function specialise(a: AlienEntity, role: AlienRole, points: number) {
  a.role = role
  a.points = points
}

export function createWave(state: GameState, scaled: ScaledConfig): AlienEntity[] {
  const stage = chapterWave(state.wave)
  const id = () => `e_${state.nextEntityId++}`
  const grid = (cols: number, rows: number) => createAlienFormation(cols, rows, state.config.width, id)
  if (stage === 6) {
    // A shooting gallery. Targets stay in play until hit. No escape penalty,
    // shared perfect-clear reward or life grant.
    const gallery = grid(6, 3)
    for (const a of gallery) {
      specialise(a, 'weaver', 50)
      sweep(a, 0)
    }
    return gallery
  }
  if (stage === 8) {
    // Five contiguous armour sections, each exactly one alien hitbox.
    const ship = grid(5, 1)
    for (const a of ship) {
      a.x += (2 - a.col) * (LAYOUT.ALIEN_COL_SPACING - LAYOUT.ALIEN_WIDTH)
      const core = a.col === 2
      specialise(a, core ? 'core' : 'wing', core ? 500 : 100)
      a.hp = Math.round((core ? 6 : 3) * scaled.flagshipHull)
      a.maxHp = a.hp
    }
    const escorts = grid(7, scaled.escortRows)
    for (const a of escorts) {
      a.row += 2
      a.y += 2 * LAYOUT.ALIEN_ROW_SPACING
      specialise(a, a.row === scaled.escortRows + 1 ? 'hunter' : 'escort', 40)
    }
    return [...ship, ...escorts]
  }
  const aliens = grid(scaled.alienCols, scaled.alienRows)
  const middle = Math.floor(scaled.alienCols / 2)
  for (const a of aliens) {
    const distance = Math.abs(a.col - middle)
    const front = a.row === scaled.alienRows - 1
    if (stage === 4 && front && distance % 2 === 0) specialise(a, 'diver', 30)
    if (stage === 5) {
      if (!a.row && !distance) specialise(a, 'commander', 100)
      else if (front && distance <= 4) specialise(a, distance % 3 === 0 ? 'hunter' : 'escort', 40)
      else if (a.row === 1 && distance === 3) specialise(a, 'splitter', 50)
    }
    if (stage === 7) {
      if (front && (distance === 3 || !distance)) specialise(a, 'captor', 100)
      else if (front && distance % 2 === 0) specialise(a, 'diver', 30)
    }
  }
  return aliens
}

function offset(x: number) {
  return Math.max(0, Math.min(LAYOUT.PLAYER_MAX_X - CENTRE, Math.round(x)))
}

function place(a: AlienEntity, point: { x: number; y: number }) {
  a.x = Math.round(point.x)
  a.y = Math.round(point.y)
}

function sweep(a: AlienEntity, age: number) {
  place(a, weavePoint(a, age))
}

export function announce(state: GameState, kind: ChapterNotice['kind'], text: string) {
  state.chapter ??= { started: state.tick }
  state.chapter.notice = { text, kind, until: state.tick + 60 }
}

/** Start an attack. The alien warns, then dives at this player. */
export function launch(a: AlienEntity, target: Player, tick: number, bend: number) {
  a.flight = {
    phase: 'warning',
    start: tick,
    homeX: a.x,
    homeY: a.y,
    fromX: a.x,
    fromY: a.y,
    target: target.slot,
    aim: target.x - CENTRE,
    bend,
  }
}

/** Ticks between raids. A dive always lands before the next one commits. */
export function raidEvery(stage: number, pace: number): number {
  return Math.max(DIVE_TICKS, Math.round((stage === 4 ? 150 : stage === 7 ? 135 : 114) / pace))
}

/** Ticks between flagship volleys. They quicken once two wings or fewer are left. */
export function volleyEvery(fan: boolean, pace: number): number {
  return Math.max(CHARGE_TICKS + 1, Math.round((fan ? 36 : 54) / pace))
}

function sendRaid(state: GameState, aliens: AlienEntity[], age: number, stage: number, pace: number) {
  // Raids pick one target at a time, so a bigger crew needs them more often
  // to share the danger.
  const cadence = raidEvery(stage, pace)
  if (age < 45 || (age - 45) % cadence !== 0) return
  const crew = Object.values(state.players).filter((p) => p.alive && p.rejoinUntil == null)
  if (!crew.length) return
  const raid = (age - 45) / cadence
  const target = crew[raid % crew.length]
  const free = aliens.filter((a) => a.alive && !a.flight && !a.captive)
  const abduct = stage === 7 && !aliens.some((a) => a.captive)
  // Vary the launch side even when the entire front row survives.
  const pick = (role: AlienRole) => {
    const choices = free.filter((a) => a.role === role)
    return choices.length ? choices[raid % choices.length] : undefined
  }
  const leader = (abduct && pick('captor')) || pick('hunter') || pick('diver') || pick('escort')
  if (!leader) return
  launch(leader, target, state.tick, raid % 2 === 0 ? 9 : -9)
  if (leader.role !== 'hunter') return
  // A hunter fixes its aim after tracking. Its escorts flank the old position.
  for (const side of [-1, 1]) {
    const escort = free.find((a) => a.role === 'escort' && a.col === leader.col + side)
    const centreAim = target.x - CENTRE
    const aim = offset(centreAim + side * FLANK)
    if (escort && Math.abs(aim - centreAim) >= PASSAGE) {
      launch(escort, target, state.tick, side * 16)
      if (escort.flight) escort.flight.aim = aim
    }
  }
}

function returnHome(a: AlienEntity, f: Flight, tick: number) {
  f.phase = 'return'
  f.start = tick
  f.fromX = a.x
  f.fromY = a.y
}

function fly(a: AlienEntity, f: Flight, state: GameState) {
  const age = state.tick - f.start
  if (f.phase === 'return') {
    place(a, flightPoint(a, f, state.tick))
    if (age >= RETURN_TICKS) delete a.flight
    return
  }
  if (f.phase === 'warning') {
    a.x = f.homeX
    a.y = f.homeY
    if (age < WARNING) return
    f.phase = 'dive'
    f.start = state.tick
    f.fromX = a.x
    f.fromY = a.y
    return
  }
  if (a.beamUntil != null) return // Stationary beam, resolved after player shots.
  if (a.role === 'hunter' && age <= TRACK_TICKS) {
    const target = Object.values(state.players).find((p) => p.slot === f.target && p.alive)
    if (target) f.aim = target.x - CENTRE
  }
  place(a, flightPoint(a, f, state.tick))
  if (a.role === 'captor' && age >= DIVE_TICKS) a.beamUntil = state.tick + BEAM_TICKS
}

export function moveRaid(state: GameState, aliens: AlienEntity[], pace = 1) {
  const chapter = state.chapter
  if (!chapter) return
  const age = state.tick - chapter.started
  if (chapter.notice && chapter.notice.until <= state.tick) delete chapter.notice
  const stage = chapterWave(state.wave)
  if (stage === 6) {
    for (const a of aliens) sweep(a, age)
    return
  }
  if (state.tick >= (chapter.disruptedUntil ?? 0)) sendRaid(state, aliens, age, stage, pace)
  let lockedHunter: Flight | undefined
  for (const a of aliens) {
    if (!a.flight) continue
    fly(a, a.flight, state)
    if (a.role === 'hunter' && a.flight?.phase === 'dive' && state.tick - a.flight.start === TRACK_TICKS) {
      lockedHunter = a.flight
    }
  }
  // A hunter can track across an escort's original lane. Peel that escort
  // away before displaying locks instead of stacking two attacks in one gap.
  if (lockedHunter) {
    for (const a of aliens) {
      const f = a.flight
      if (
        a.role === 'escort' &&
        f?.phase === 'dive' &&
        f.start === lockedHunter.start &&
        Math.abs(f.aim - lockedHunter.aim) < PASSAGE
      ) {
        returnHome(a, f, state.tick)
      }
    }
  }
}

export function loseLife(state: GameState, p: Player, events: ServerEvent[], cause: HitCause) {
  p.alive = false
  p.lastHit = cause
  p.losses = { ...p.losses, [cause]: (p.losses?.[cause] ?? 0) + 1 }
  p.lives--
  if (state.teamStats) state.teamStats.deathsThisWave++
  p.shotQueuedTick = null
  p.respawnAtTick = p.lives > 0 ? state.tick + state.config.respawnDelayTicks : null
  events.push({ type: 'event', name: 'player_died', data: { playerId: p.id } })
}

function diveCause({ role }: AlienEntity): HitCause {
  return role === 'hunter' ? 'hunter' : role === 'shard' ? 'splitter' : 'dive'
}

function exposed(p: Player, tick: number) {
  return p.alive && (p.invulnerableUntilTick ?? 0) <= tick
}

function diveVictim(crew: Player[], alien: AlienEntity, tick: number) {
  return crew.find((p) => exposed(p, tick) && Math.abs(p.x - (alien.x + CENTRE)) < CONTACT)
}

function canRescue(state: GameState, victim: Player) {
  return Object.values(state.players).some((p) => p !== victim && p.lives > 0 && !p.captured && p.rejoinUntil == null)
}

function clearCaptive(a: AlienEntity) {
  delete a.captive
  delete a.captiveUntil
}

// Player bullets have priority over contact, including on the beam's final tick.
export function resolveRaid(state: GameState, aliens: AlienEntity[], events: ServerEvent[]) {
  const crew = Object.values(state.players)
  for (const a of aliens) {
    if (!a.alive || (!a.flight && !a.captive)) continue
    if (a.captive != null) {
      const prisoner = crew.find((p) => p.slot === a.captive)
      if (!prisoner) {
        clearCaptive(a)
        if (state.chapter?.notice?.kind === 'capture') state.chapter.notice = undefined
      } else if (!canRescue(state, prisoner) || state.tick >= (a.captiveUntil ?? 0)) {
        clearCaptive(a)
        delete prisoner.captured
        loseLife(state, prisoner, events, 'captive')
        announce(state, 'warning', `P${prisoner.slot} LOST  /  RESCUE FAILED`)
      }
    }
    const f = a.flight
    if (f?.phase !== 'dive') continue
    if (a.role === 'captor') {
      if (a.beamUntil == null || state.tick < a.beamUntil) continue
      delete a.beamUntil
      const p = crew.find((p) => exposed(p, state.tick) && p.x >= a.x && p.x < a.x + LAYOUT.ALIEN_WIDTH)
      if (p && canRescue(state, p)) {
        p.captured = true
        p.alive = false
        p.shotQueuedTick = null
        a.captive = p.slot
        a.captiveUntil = state.tick + CAPTIVITY
        announce(state, 'capture', `P${p.slot} CAPTURED  /  SHOOT THE CAPTOR`)
      } else if (p) loseLife(state, p, events, 'beam')
      returnHome(a, f, state.tick)
    } else if (a.y + LAYOUT.ALIEN_HEIGHT > LAYOUT.PLAYER_Y) {
      const victim = diveVictim(crew, a, state.tick)
      if (victim) loseLife(state, victim, events, diveCause(a))
      returnHome(a, f, state.tick)
    }
  }
}

export function onDestroyed(state: GameState, alien: AlienEntity, shooter: Player | undefined, aliens: AlienEntity[]) {
  if (alien.role === 'commander' && state.chapter) {
    state.chapter.disruptedUntil = state.tick + DISRUPTION
    for (const a of aliens) {
      if (a.flight) returnHome(a, a.flight, state.tick)
    }
    announce(state, 'warning', 'COMMANDER DOWN  /  FLEET DISRUPTED')
  }
  if (alien.role === 'splitter') {
    for (const sign of [-1, 1]) {
      const shard: AlienEntity = {
        ...alien,
        id: `e_${state.nextEntityId++}`,
        role: 'shard',
        points: 20,
        alive: true,
        x: offset(alien.x + sign * 4),
      }
      // Each half independently peels out of the fleet. Both can attack
      // even when an intact alien below still owns the column's shot.
      const target = Object.values(state.players).find((p) => p.alive && p.rejoinUntil == null)
      if (target && state.tick >= (state.chapter?.disruptedUntil ?? 0)) {
        launch(shard, target, state.tick, sign * 14)
        if (shard.flight) shard.flight.aim = offset(shard.flight.aim + sign * 8)
      }
      state.entities.push(shard)
    }
  }
  if (alien.captive != null) {
    const freed = Object.values(state.players).find((p) => p.slot === alien.captive && p.captured)
    if (freed) {
      delete freed.captured
      freed.rescueY = Math.min(LAYOUT.PLAYER_Y - 1, alien.y + LAYOUT.ALIEN_HEIGHT)
      freed.x = alien.x + CENTRE
      freed.respawnAtTick = state.tick + LAYOUT.PLAYER_Y - freed.rescueY
      if (shooter && shooter !== freed) {
        shooter.rescues = (shooter.rescues ?? 0) + 1
        announce(state, 'rescue', `P${shooter.slot} RESCUED P${freed.slot}`)
      } else announce(state, 'rescue', `P${freed.slot} FREED`)
    }
  }
  const f = alien.flight
  if (shooter && f?.phase === 'dive' && alien.role !== 'captor' && state.tick - f.start >= COMMIT_TICKS) {
    // Use the same target as contact would, even when several ships overlap.
    const saved = diveVictim(Object.values(state.players), alien, state.tick)
    if (saved && saved !== shooter && saved.rejoinUntil == null) {
      shooter.interceptions = (shooter.interceptions ?? 0) + 1
      announce(state, 'intercept', `P${shooter.slot} SAVED P${saved.slot}  +${INTERCEPT_BONUS}`)
      return INTERCEPT_BONUS
    }
  }
  return 0
}

// Alternating batteries leave lanes open. As the wings fall, the core
// quickens and fires a three-lane fan. Every shot still travels vertically.
export function fireFlagship(state: GameState, aliens: AlienEntity[], canFire: boolean, pace = 1) {
  const chapter = state.chapter
  if (!chapter) return
  if (!chapter.salvo) {
    if (!canFire) return
    const ageAtFire = state.tick - chapter.started + CHARGE_TICKS
    const fan = aliens.filter((a) => a.role === 'wing').length <= 2
    const interval = volleyEvery(fan, pace)
    if (ageAtFire % interval === 0 && aliens.some((a) => a.hp)) {
      chapter.salvo = { at: state.tick + CHARGE_TICKS, outer: (ageAtFire / interval) % 2 === 0, fan }
    }
    return
  }
  // Consume the charge even if every player is respawning. Never replay a
  // missed volley when a player returns or a room resumes.
  if (chapter.salvo.at > state.tick) return
  const { salvo, ...rest } = chapter
  state.chapter = rest
  if (!canFire || salvo.at !== state.tick) return
  for (const a of aliens) {
    for (const port of batteryPorts(a, salvo)) {
      state.entities.push({
        kind: 'bullet',
        id: `ab_${state.tick}_${a.id}_${port - CENTRE}`,
        ownerId: null,
        x: a.x + port,
        y: a.y + LAYOUT.ALIEN_HEIGHT,
        dy: 1,
      })
    }
  }
}
