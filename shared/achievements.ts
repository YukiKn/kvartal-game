export type AchievementRarity = 'common' | 'rare' | 'epic'
export type AchievementGame = 'arcade' | 'miner' | 'cups' | 'roulette' | 'poker' | 'blackjack' | 'durak'
export type AchievementIcon =
  | 'sparkles' | 'gem' | 'layers' | 'shield' | 'cup' | 'crown'
  | 'wheel' | 'target' | 'spade' | 'flame' | 'coins' | 'zap' | 'swords' | 'trophy'

export type AchievementDef = {
  id: string
  game: AchievementGame
  rarity: AchievementRarity
  icon: AchievementIcon
  title: string
  description: string
}

export const ACHIEVEMENTS = [
  {
    id: 'first_spark',
    game: 'arcade',
    rarity: 'common',
    icon: 'sparkles',
    title: 'Перший азарт',
    description: 'Виграйте свій перший раунд у будь-якій міні-грі.',
  },
  {
    id: 'miner_first_gem',
    game: 'miner',
    rarity: 'common',
    icon: 'gem',
    title: 'Перший кристал',
    description: 'Успішно заберіть виграш у «Мінері».',
  },
  {
    id: 'miner_deep_vein',
    game: 'miner',
    rarity: 'rare',
    icon: 'layers',
    title: 'Глибока жила',
    description: 'Відкрийте щонайменше 6 кристалів за один переможний раунд «Мінера».',
  },
  {
    id: 'miner_sapper',
    game: 'miner',
    rarity: 'epic',
    icon: 'shield',
    title: 'Сапер Кварталу',
    description: 'Заберіть виграш на полі з 5 мінами, відкривши щонайменше 4 кристали.',
  },
  {
    id: 'cups_sharp_eye',
    game: 'cups',
    rarity: 'common',
    icon: 'cup',
    title: 'Пильне око',
    description: 'Вгадайте стаканчик із золотою монеткою.',
  },
  {
    id: 'cups_hat_trick',
    game: 'cups',
    rarity: 'rare',
    icon: 'crown',
    title: 'Майстер наперстків',
    description: 'Здобудьте 5 перемог у «Трьох стаканчиках».',
  },
  {
    id: 'roulette_croupier',
    game: 'roulette',
    rarity: 'common',
    icon: 'wheel',
    title: 'Щасливий сектор',
    description: 'Виграйте ставку за столом європейської рулетки.',
  },
  {
    id: 'roulette_sniper',
    game: 'roulette',
    rarity: 'epic',
    icon: 'target',
    title: 'Пряме влучання ×36',
    description: 'Вгадайте точне число або зелений 0 у рулетці.',
  },
  {
    id: 'poker_shark',
    game: 'poker',
    rarity: 'common',
    icon: 'spade',
    title: 'Акула холдему',
    description: 'Виграйте роздачу в Техаському холдемі.',
  },
  {
    id: 'poker_high_combo',
    game: 'poker',
    rarity: 'epic',
    icon: 'flame',
    title: 'Старша комбінація',
    description: 'Виграйте роздачу в покері зі стрітом або сильнішою комбінацією.',
  },
  {
    id: 'blackjack_winner',
    game: 'blackjack',
    rarity: 'common',
    icon: 'coins',
    title: 'Перемога за столом',
    description: 'Виграйте роздачу в «Блекджек».',
  },
  {
    id: 'blackjack_natural',
    game: 'blackjack',
    rarity: 'rare',
    icon: 'zap',
    title: 'Чисте 21',
    description: 'Виграйте роздачу в «Блекджек», зібравши рівно 21 очко.',
  },
  {
    id: 'durak_champion',
    game: 'durak',
    rarity: 'common',
    icon: 'swords',
    title: 'Король відбою',
    description: 'Переможіть у партії «Дурня».',
  },
  {
    id: 'arcade_all_rounder',
    game: 'arcade',
    rarity: 'epic',
    icon: 'trophy',
    title: 'Володар клубу',
    description: 'Здобудьте хоча б одну перемогу в усіх 6 міні-іграх.',
  },
] as const satisfies readonly AchievementDef[]

export type AchievementId = typeof ACHIEVEMENTS[number]['id']
export type UnlockedAchievement = { id: AchievementId; unlockedAt: string }

export const achievementById = Object.fromEntries(
  ACHIEVEMENTS.map(item => [item.id, item]),
) as Record<AchievementId, typeof ACHIEVEMENTS[number]>

export const achievementIds = ACHIEVEMENTS.map(item => item.id) as AchievementId[]
export function isAchievementId(value: string): value is AchievementId {
  return Object.hasOwn(achievementById, value)
}
