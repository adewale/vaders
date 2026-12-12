import { describe, expect, test } from 'bun:test'
import { readRoomCode } from './roomResponse'

describe('room requests', () => {
  for (const action of ['create room', 'matchmake'] as const) {
    test(`${action} checks capacity and validates the code before connecting`, async () => {
      const full = Response.json({ code: 'matchmaker_full' }, { status: 503 })
      await expect(readRoomCode(full, action)).rejects.toThrow(/503.*try again/)
      for (const input of ['{}', 'not JSON', 'null', '{"roomCode":"BAD"}', '{"roomCode":123456}']) {
        await expect(readRoomCode(new Response(input), action)).rejects.toThrow('invalid room code')
      }
      expect(await readRoomCode(Response.json({ roomCode: 'AB12YZ' }), action)).toBe('AB12YZ')
    })
  }
})
