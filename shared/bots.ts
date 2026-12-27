export const botDifficulties = ['easy', 'medium', 'hard'] as const
export type BotDifficulty = (typeof botDifficulties)[number]

export const botProfiles = ['aggressive', 'cautious', 'trader', 'balanced'] as const
export type BotProfile = (typeof botProfiles)[number]

export type BotMeta = {
  difficulty: BotDifficulty
  profile: BotProfile
}

export type BotSpec = {
  difficulty: BotDifficulty
  profile?: BotProfile
}

export const botDifficultyLabels: Record<BotDifficulty, string> = {
  easy: 'Легкий',
  medium: 'Середній',
  hard: 'Складний',
}

export const botProfileLabels: Record<BotProfile, string> = {
  aggressive: 'Агресивний інвестор',
  cautious: 'Обережний накопичувач',
  trader: 'Активний торговець',
  balanced: 'Збалансований стратег',
}

export const botNames: readonly string[] = [
  'Олена (бот)',
  'Тарас (бот)',
  'Софія (бот)',
  'Максим (бот)',
  'Дарина (бот)',
  'Назар (бот)',
  'Злата (бот)',
  'Роман (бот)',
]

export function isBot(player: { bot?: BotMeta | null } | undefined): boolean {
  return Boolean(player?.bot)
}

export function pickBotProfile(existingBots: readonly { bot?: BotMeta }[], preferred?: BotProfile): BotProfile {
  if (preferred) return preferred
  const counts = new Map<BotProfile, number>(botProfiles.map(profile => [profile, 0]))
  for (const player of existingBots) {
    if (player.bot) counts.set(player.bot.profile, (counts.get(player.bot.profile) ?? 0) + 1)
  }
  let best: BotProfile = botProfiles[0]
  let minCount = Infinity
  for (const profile of botProfiles) {
    const count = counts.get(profile) ?? 0
    if (count < minCount) {
      minCount = count
      best = profile
    }
  }
  return best
}
