/** Validate the HTTP response before constructing any WebSocket URL. */
export async function readRoomCode(response: Response, action: 'create room' | 'matchmake'): Promise<string> {
  if (!response.ok) {
    const retry = response.status === 503 ? ' — server busy, try again shortly' : ''
    throw new Error(`Failed to ${action}: ${response.status}${retry}`)
  }
  const body: unknown = await response.json().catch(() => null)
  const code = body && typeof body === 'object' && 'roomCode' in body ? body.roomCode : null
  if (typeof code !== 'string' || !/^[A-Z0-9]{6}$/.test(code)) {
    throw new Error(`Failed to ${action}: invalid room code`)
  }
  return code
}
