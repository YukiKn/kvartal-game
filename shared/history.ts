import type { PublicRoom, RoomState, Snapshot } from './protocol.ts'

// Both channels use one append-only sequence. A fresh binding always starts
// with a complete window, including after a reconnect to the same room.
export type RoomUpdate = Snapshot & { historyBase?: number }
export const historyLimit = 80

// Committed entries are contiguous across the two channels (unique code/id).
export function coversHistory(room: Pick<RoomState,'logs'|'chat'|'sequence'>, base?: number) {
  if (base === room.sequence) return true
  if (base === undefined || base > room.sequence || room.sequence - base > historyLimit) return false
  const count = room.logs.length + room.chat.length
  return count === room.sequence - base &&
    room.logs.every(entry => entry.id > base && entry.id <= room.sequence) &&
    room.chat.every(entry => entry.id > base && entry.id <= room.sequence)
}

function cursor(room: PublicRoom) {
  return Math.max(room.logs.at(-1)?.id ?? 0, room.chat.at(-1)?.id ?? 0)
}

export function historyUpdate(snapshot: Snapshot, base: number | undefined, sequence: number): RoomUpdate {
  if (base === undefined || base > sequence || sequence - base > historyLimit) return snapshot
  const { room } = snapshot
  const logs = base === sequence ? [] : room.logs.filter(entry => entry.id > base)
  const chat = base === sequence ? [] : room.chat.filter(entry => entry.id > base)
  if (logs.length + chat.length !== sequence - base) return snapshot
  return { ...snapshot, historyBase: base, room: { ...room, logs, chat } }
}

function append<T>(previous: T[], added: T[]) {
  return added.length ? [...previous, ...added].slice(-historyLimit) : previous
}

export function restoreHistory(previous: Snapshot | undefined, update: RoomUpdate): Snapshot | undefined {
  if (update.historyBase === undefined) return update
  const { historyBase, room, ...snapshot } = update
  if (!previous || previous.room.code !== room.code || previous.you !== update.you ||
      cursor(previous.room) !== historyBase) return undefined
  return { ...snapshot, room: { ...room,
    logs: append(previous.room.logs, room.logs),
    chat: append(previous.room.chat, room.chat),
  } }
}
