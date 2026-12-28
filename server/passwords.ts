import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

export class PasswordBusy extends Error {}

// Shared by room and administrator passwords. Bound both native memory and
// the number of requests retaining a password while waiting for a worker.
export function passwordQueue(parallel: number, waiting: number) {
  let active = 0
  const queue: Array<() => void> = []
  return async function run<T>(job: () => Promise<T>) {
    if (active < parallel) active++
    else {
      if (queue.length >= waiting) throw new PasswordBusy()
      await new Promise<void>(resolve => queue.push(resolve))
    }
    try {
      return await job()
    } finally {
      const next = queue.shift()
      if (next) next() // Transfer the slot without a gap.
      else active--
    }
  }
}

const run = passwordQueue(2, 8)
export function deriveKey(password: string, salt: Buffer, bytes: 32 | 64) {
  return run(() => new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, bytes, { maxmem: 64 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error)
      else resolve(key)
    })
  }))
}

export async function hashRoomPassword(password: string) {
  const salt = randomBytes(16)
  const key = await deriveKey(password, salt, 32)
  return ['scrypt', salt.toString('hex'), key.toString('hex')].join('$')
}

export async function verifyRoomPassword(password: string, encoded: string) {
  const parts = encoded.split('$')
  if (parts.length !== 3 || parts[0] !== 'scrypt' || !/^[a-f0-9]{32}$/i.test(parts[1])
    || !/^[a-f0-9]{64}$/i.test(parts[2])) return false
  const key = await deriveKey(password, Buffer.from(parts[1], 'hex'), 32)
  return timingSafeEqual(key, Buffer.from(parts[2], 'hex'))
}
