import { board, groups, properties, rentRate } from './board.ts'
import type { Asset, Bundle, RoomState, Trade } from './protocol.ts'

type Assets = Record<number, Asset>
type Table = Pick<RoomState, 'assets' | 'turn' | 'debt'> & { players: { id: string; cash: number }[] }
type Terms = Pick<Trade, 'from' | 'to' | 'offer' | 'want'>

export function mortgageFee(id: number) {
  const cell = board[id]
  return cell && 'price' in cell ? Math.ceil(Math.floor(cell.price / 2) / 10) : 0
}

// Lock the absolute deadline, not the countdown that changes every turn.
export function assetQuote(assets: Assets, trade: Terms) {
  return JSON.stringify([...trade.offer.cells, ...trade.want.cells].map(id => {
    const a = assets[id]
    return [id, a?.owner, a?.level, a?.mortgaged, a?.mortgageReleaseTurn, a?.mortgaged ? mortgageFee(id) : 0]
  }))
}

export function quoteValid(assets: Assets, t: Trade) {
  return !(t.offer.cells.length || t.want.cells.length) || t.assetQuote === assetQuote(assets, t)
}

export function tradeBalances(room: Table, trade: Terms) {
  function side(id: string, give: Bundle, take: Bundle) {
    const cash = room.players.find(p => p.id === id)?.cash ?? 0
    const fee = take.cells.reduce((sum, key) => sum + (room.assets[key]?.mortgaged ? mortgageFee(key) : 0), 0)
    const debt = room.players[room.turn].id === id ? room.debt?.amount ?? 0 : 0
    const balance = cash + take.cash - give.cash - fee
    const outgoing = give.cells.length > 0 || give.passes > 0 || give.cash > 0 || fee > 0
    return { id, cash, fee, debt, balance, blocked: outgoing && balance < debt && debt > 0 }
  }
  return [side(trade.from, trade.offer, trade.want), side(trade.to, trade.want, trade.offer)]
}

export function rentChanges(assets: Assets, trade: Terms) {
  const next = { ...assets }
  for (const [bundle, owner] of [[trade.offer, trade.to], [trade.want, trade.from]] as const) {
    for (const id of bundle.cells) if (assets[id]) next[id] = { ...assets[id], owner }
  }
  return properties.flatMap(cell => {
    const id = cell.id
    if (!assets[id]) return []
    const before = rentRate(cell, assets)
    const after = rentRate(cell, next)
    if (assets[id].owner === next[id].owner && before.rate === after.rate) return []
    return [{ id, owner: next[id].owner, before, after }]
  })
}

const streets = Object.keys(groups).map(key => properties.filter(c => c.group === key))
export function completionOptions(assets: Assets) {
  const active = (id: number) => assets[id] && !assets[id].mortgaged ? assets[id].owner : undefined
  const options: { cell: number; buyer: string; seller: string; price: number }[] = []
  for (const group of streets) {
    const first = active(group[0].id)
    if (first && group.every(c => active(c.id) === first)) return []
    for (const cell of group) {
      const seller = active(cell.id)
      const rest = group.filter(c => c !== cell)
      const buyer = active(rest[0].id)
      if (buyer && seller && buyer !== seller && rest.every(c => active(c.id) === buyer)) {
        options.push({ cell: cell.id, buyer, seller, price: Math.ceil(cell.price * 1.5) })
      }
    }
  }
  return options
}
