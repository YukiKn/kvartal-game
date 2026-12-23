import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ChevronRight, Search } from 'lucide-react'
import { board, groups, money, mortgageTurnsRemaining, rentLabel, rentRate, turnCountLabel } from '../shared/board.ts'
import type { Cell } from '../shared/board.ts'
import type { PublicRoom } from '../shared/protocol.ts'
import { CellIcon, useCities } from './Icons.tsx'
import { PropertyCard } from './Panels.tsx'
import type { Act } from './Panels.tsx'

const filters = { all: 'Усі', free: 'Вільні', mine: 'Мої', pledged: 'У заставі' }
type Filter = keyof typeof filters

function normalize(text: string) {
  return text.toLocaleLowerCase('uk').replace(/[^\p{L}\p{N}]/gu, '')
}

function category(cell: Cell) {
  if (!('price' in cell)) return 'Міська клітинка'
  if (cell.group) return groups[cell.group][0]
  return cell.kind === 'station' ? 'Цифровий сервіс' : 'Кінотеатр'
}

function describe(cell: Cell, room?: PublicRoom) {
  if (!('price' in cell)) return { detail: category(cell), amount: cell.kind === 'tax' ? money(cell.amount!) : '' }
  const asset = room?.assets[cell.id]
  if (!asset || !room) return { detail: category(cell), amount: money(cell.price) }
  const owner = room.players.find(player => player.id === asset.owner)
  if (asset.mortgaged) {
    return { detail: 'У заставі · ' + owner?.name, amount: turnCountLabel(mortgageTurnsRemaining(asset, room.turnNumber)) }
  }
  return { detail: 'Оренда · ' + owner?.name, amount: rentLabel(rentRate(cell, room.assets)) }
}

export function CellDirectory({ room, you, ownOnly, act, pending, clearError }: {
  room?: PublicRoom; you: string | null; ownOnly: boolean; act: Act; pending: boolean; clearError: () => void
}) {
  const cities = useCities()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>(ownOnly ? 'mine' : 'all')
  const [selected, setSelected] = useState<Cell>()
  const list = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const back = useRef<HTMLButtonElement>(null)
  const lastRow = useRef<HTMLButtonElement | null>(null)
  const scroll = useRef(0)
  useLayoutEffect(() => {
    if (selected) {
      back.current?.focus()
    } else if (lastRow.current && list.current) {
      list.current.scrollTop = scroll.current
      const focus = lastRow.current.isConnected ? lastRow.current : search.current
      focus?.focus({ preventScroll: true })
    }
  }, [selected])
  const needle = normalize(query)
  const matches = board.filter(cell => {
    const asset = room?.assets[cell.id]
    if (filter === 'mine' && (!you || asset?.owner !== you)) return false
    if (filter === 'free' && (!('price' in cell) || asset)) return false
    if (filter === 'pledged' && !asset?.mortgaged) return false
    const label = 'price' in cell ? cell.label ?? '' : ''
    return [cell.name, label, category(cell), cities[cell.id]?.[0] ?? ''].some(value => normalize(value).includes(needle))
  })
  const options: Filter[] = ['all', 'free']
  if (you) options.push('mine')
  if (room && room.status !== 'lobby') options.push('pledged')
  return <>
    <div hidden={Boolean(selected)}>
      <label className="cell-search"><Search size={18} />
        <input type="search" ref={search} aria-label="Пошук клітинки" placeholder="Компанія, група або місто" value={query}
          onChange={event => { setQuery(event.target.value); list.current?.scrollTo(0, 0) }} />
      </label>
      <div className="cell-options">
        {!ownOnly && options.map(key => <button type="button" key={key} aria-pressed={key === filter}
          onClick={() => { setFilter(key); list.current?.scrollTo(0, 0) }}>{filters[key]}</button>)}
        <small role="status">Знайдено {matches.length}</small>
      </div>
      <div className="cell-results" ref={list}>
        {!matches.length && <p>{ownOnly && !needle ? 'Куплені компанії з’являться тут.' : 'Збігів немає. Змініть пошук або фільтр.'}</p>}
        {matches.map(cell => {
          const city = cities[cell.id]?.[0]
          const { detail, amount } = describe(cell, room)
          return <button type="button" className="cell-result" key={cell.id} onClick={event => {
            lastRow.current = event.currentTarget
            scroll.current = list.current?.scrollTop ?? 0
            setSelected(cell)
          }}>
            <CellIcon cell={cell} size={32} />
            <span><b>{city && city+' · '}{cell.name}</b><small>{detail}</small></span>
            <strong>{amount}</strong><ChevronRight size={16} />
          </button>
        })}
      </div>
    </div>
    {selected && <>
      <button type="button" className="text-button back-to-results" ref={back}
        onClick={() => { clearError(); setSelected(undefined) }}><ArrowLeft size={16} /> До списку</button>
      <PropertyCard cell={selected} room={room} you={you} act={act} pending={pending} />
    </>}
  </>
}
