import { expect, test } from 'bun:test'
import { describeServerError } from './serverErrors'

test('players read a sentence, never a code', () => {
  expect(describeServerError('room_full', 'Room is full')).toBe('That room is full. A room holds four players.')
  // A newer server may know codes this client doesn't.
  expect(describeServerError('toString' as never, 'Something new')).toBe('Something new')
})
