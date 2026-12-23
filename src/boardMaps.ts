import { board, groups, type Cell, type Group } from '../shared/board.ts'

export const mapNames = {local:'Квартал', world:'Світ', usa:'США', europe:'Європа', asia:'Азія'}
export type BoardMap = keyof typeof mapNames
export const mapIds = Object.keys(mapNames) as BoardMap[]

type Line = Group | 'station' | 'utility'
const brands: Record<Exclude<BoardMap,'local'>, Record<Line,[string,...string[]]>> = {
  world: {
    brick: ['Їжа й напої','Coca-Cola','McDonald’s'],
    sky: ['Спорт','Adidas','Puma','Nike'],
    rose: ['Розваги','Spotify','PlayStation','Twitch'],
    amber: ['Торгівля','IKEA','eBay','AliExpress'],
    red: ['Автомобілі','Toyota','BMW','Tesla'],
    gold: ['Платежі','PayPal','Visa','Mastercard'],
    teal: ['Електроніка','Sony','Samsung','NVIDIA'],
    blue: ['Технології','Google','Apple'],
    station: ['Цифрові сервіси','WhatsApp','Airbnb','Uber','Instagram'],
    utility: ['Відеосервіси','Netflix','YouTube'],
  },
  usa: {
    brick: ['Ресторани','KFC','Burger King'],
    sky: ['Їжа й напої','Taco Bell','Starbucks','Coca-Cola'],
    rose: ['Ігри','EA','Epic Games','Valve'],
    amber: ['Торгівля','Target','Etsy','eBay'],
    red: ['Автомобілі','Ford','Chevrolet','Jeep'],
    gold: ['Платежі','American Express','Stripe','Visa'],
    teal: ['Комп’ютери','Dell','HP','Intel'],
    blue: ['Технології','Microsoft','Apple'],
    station: ['Цифрові сервіси','Reddit','Pinterest','Dropbox','Meta'],
    utility: ['Відеосервіси','HBO','YouTube'],
  },
  europe: {
    brick: ['Супермаркети','Carrefour','Tesco'],
    sky: ['Мода','Zara','Dior','Zalando'],
    rose: ['Звук','Deezer','SoundCloud','Spotify'],
    amber: ['Промисловість','Bosch','Siemens','Airbus'],
    red: ['Автомобілі','Volkswagen','Audi','Ferrari'],
    gold: ['Фінанси','Revolut','Wise','Deutsche Bank'],
    teal: ['Зв’язок','Orange','Vodafone','Deutsche Telekom'],
    blue: ['Технології','Nokia','SAP'],
    station: ['Цифрові сервіси','Booking.com','Vinted','Just Eat','Deliveroo'],
    utility: ['Відеосервіси','Dailymotion','ITVX'],
  },
  asia: {
    brick: ['Торгівля','Uniqlo','Shopee'],
    sky: ['Фототехніка','Nikon','Fujifilm','DJI'],
    rose: ['Ігри','Sega','Konami','Razer'],
    amber: ['Смартфони','Xiaomi','Huawei','OnePlus'],
    red: ['Автомобілі','Honda','Hyundai','Toyota'],
    gold: ['Платежі','Paytm','PhonePe','Alipay'],
    teal: ['Комп’ютери','ASUS','Acer','Lenovo'],
    blue: ['Електроніка','Sony','Samsung'],
    station: ['Цифрові сервіси','LINE','WeChat','Grab','Baidu'],
    utility: ['Відеосервіси','Bilibili','TikTok'],
  },
}

export type MapCell = Cell & { logo?: string; category?: string }
export function mapBoard(map: BoardMap): MapCell[] {
  if (map === 'local') return board
  const counts = new Map<Line,number>()
  return board.map(cell => {
    if (!('price' in cell)) return cell
    const line = cell.kind === 'street' ? cell.group! : cell.kind
    const index = (counts.get(line) ?? 0) + 1
    counts.set(line,index)
    const row = brands[map][line]
    const name = row[index]
    const logo = name.toLowerCase().replace(/[^a-z0-9]/g,'')
    return {...cell, name, label:undefined, logo, category:row[0]}
  })
}

export function category(cell: MapCell) {
  if (cell.category) return cell.category
  if (!('price' in cell)) return 'Міська клітинка'
  if (cell.group) return groups[cell.group][0]
  return cell.kind === 'station' ? 'Цифровий сервіс' : 'Кінотеатр'
}

// The server stores the original captions. Only translate game events, never chat or player names.
export function mapText(cards: MapCell[], text: string) {
  if (cards === board || text.startsWith('Хід · ')) return text
  if (text.startsWith('Шанс · ') || !text.includes(' · ')) {
    text = text.replace('Лекція в KSE', 'Зустріч у '+cards[39].name)
      .replace('Вечір у клубі «Нульовий»', 'Подія від '+cards[11].name)
      .replace('Послуга в Дії', 'Послуга від '+cards[5].name)
      .replace('Запрошення до кіно','Підписка на відеосервіс')
      .replace('найближчого кінотеатру','найближчого відеосервісу')
  }
  const divider = text.indexOf(' · ')
  for (const cell of cards) {
    if (!cell.logo) continue
    const original = board[cell.id].name
    if (text.includes('«'+original+'»')) return text.replace('«'+original+'»','«'+cell.name+'»')
    const mark = ' · '+original
    if (divider >= 0 && (text.startsWith(mark+'.',divider) || text.startsWith(mark+' · ',divider)))
      return text.replace(mark,' · '+cell.name)
  }
  return text
}
