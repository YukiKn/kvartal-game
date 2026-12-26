import { isAchievementId, type AchievementId, type UnlockedAchievement } from '../shared/achievements.ts'
import { blackjackValue } from '../shared/cards.ts'
import { bestPoker } from '../shared/poker.ts'
import type { CardGameState, RoomState, RoulettePayment } from '../shared/protocol.ts'
import type { AuthDatabase } from './auth.ts'
import { hasWonCardHand } from './stats.ts'

const ALL_MINI_GAMES = ['miner', 'cups', 'roulette', 'poker', 'blackjack', 'durak'] as const

export function minerRoundAchievements(miner?: CardGameState['miner']): AchievementId[] {
  if (miner?.status !== 'won') return []
  const unlocked: AchievementId[] = ['first_spark', 'miner_first_gem']
  if (miner.safe.length >= 6) unlocked.push('miner_deep_vein')
  if (miner.mines.length >= 5 && miner.safe.length >= 4) unlocked.push('miner_sapper')
  return unlocked
}

export function cupsRoundAchievements(won: boolean): AchievementId[] {
  return won ? ['first_spark', 'cups_sharp_eye'] : []
}

export function roulettePaymentAchievements(pay: Pick<RoulettePayment, 'kind' | 'value' | 'stake' | 'payout'>): AchievementId[] {
  if (pay.payout <= pay.stake) return []
  const unlocked: AchievementId[] = ['first_spark', 'roulette_croupier']
  if (pay.kind === 'number' || (pay.kind === 'color' && pay.value === 'green')) unlocked.push('roulette_sniper')
  return unlocked
}

export function cardHandAchievements(
  room: Pick<RoomState, 'poker' | 'blackjack' | 'durak'>,
  game: 'poker' | 'blackjack' | 'durak',
  playerId: string,
): AchievementId[] {
  const hand = room[game]?.hand
  if (!hand || !hasWonCardHand(hand.seats, playerId, game)) return []
  if (game === 'durak') return ['first_spark', 'durak_champion']
  if (game === 'blackjack') {
    const seat = room.blackjack?.hand?.seats.find(item => item.id === playerId)
    const unlocked: AchievementId[] = ['first_spark', 'blackjack_winner']
    if (seat && blackjackValue(seat.hand) === 21) unlocked.push('blackjack_natural')
    return unlocked
  }
  const pokerHand = room.poker?.hand
  const seat = pokerHand?.seats.find(item => item.id === playerId)
  const unlocked: AchievementId[] = ['first_spark', 'poker_shark']
  if (seat && !seat.folded && pokerHand && pokerHand.board.length === 5 && seat.hand.length === 2) {
    if (bestPoker([...seat.hand, ...pokerHand.board]).rank >= 4) unlocked.push('poker_high_combo')
  }
  return unlocked
}

export function statsAchievements(stats: readonly { game: string; wins: number }[]): AchievementId[] {
  const winsByGame = new Map<string, number>()
  for (const row of stats) {
    const wins = Number(row.wins)
    if (Number.isFinite(wins) && wins > 0) winsByGame.set(row.game, wins)
  }
  const unlocked: AchievementId[] = []
  if ([...winsByGame.entries()].some(([game, wins]) => (ALL_MINI_GAMES as readonly string[]).includes(game) && wins >= 1)) {
    unlocked.push('first_spark')
  }
  if ((winsByGame.get('miner') ?? 0) >= 1) unlocked.push('miner_first_gem')
  if ((winsByGame.get('cups') ?? 0) >= 1) unlocked.push('cups_sharp_eye')
  if ((winsByGame.get('cups') ?? 0) >= 5) unlocked.push('cups_hat_trick')
  if ((winsByGame.get('roulette') ?? 0) >= 1) unlocked.push('roulette_croupier')
  if ((winsByGame.get('poker') ?? 0) >= 1) unlocked.push('poker_shark')
  if ((winsByGame.get('blackjack') ?? 0) >= 1) unlocked.push('blackjack_winner')
  if ((winsByGame.get('durak') ?? 0) >= 1) unlocked.push('durak_champion')
  if (ALL_MINI_GAMES.every(game => (winsByGame.get(game) ?? 0) >= 1)) unlocked.push('arcade_all_rounder')
  return unlocked
}

export async function syncUserAchievements(
  db: AuthDatabase,
  userId: string,
  extraCandidates: readonly AchievementId[] = [],
): Promise<AchievementId[]> {
  const stats = await db.query('SELECT game, wins FROM kvartal_auth_game_stats WHERE user_id = $1', [userId])
  const candidates = [...new Set([...extraCandidates, ...statsAchievements(stats.rows)])].filter(isAchievementId)
  if (!candidates.length) return []
  const placeholders = candidates.map((_, index) => `($1, $${index + 2})`).join(', ')
  const inserted = await db.query(
    `INSERT INTO kvartal_user_achievements (user_id, achievement_id)
     VALUES ${placeholders}
     ON CONFLICT (user_id, achievement_id) DO NOTHING
     RETURNING achievement_id`,
    [userId, ...candidates],
  )
  return inserted.rows
    .map(row => String(row.achievement_id))
    .filter(isAchievementId)
}

export async function listUserAchievements(db: AuthDatabase, userId: string): Promise<UnlockedAchievement[]> {
  await syncUserAchievements(db, userId)
  const result = await db.query(
    `SELECT achievement_id AS id, unlocked_at AS "unlockedAt"
     FROM kvartal_user_achievements
     WHERE user_id = $1
     ORDER BY unlocked_at ASC`,
    [userId],
  )
  return result.rows
    .filter(row => isAchievementId(String(row.id)))
    .map(row => ({
      id: row.id as AchievementId,
      unlockedAt: row.unlockedAt instanceof Date ? row.unlockedAt.toISOString() : String(row.unlockedAt),
    }))
}
