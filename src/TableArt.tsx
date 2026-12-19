import type { PlayingCard } from '../shared/protocol.ts'

const pipRows: Record<number, number[]> = {
  2: [1,0,1], 3: [1,1,1], 4: [2,0,2], 5: [2,1,2], 6: [2,2,2],
  7: [2,1,2,0,2], 8: [2,1,2,1,2], 9: [2,0,2,1,2,0,2], 10: [2,1,2,0,2,1,2],
}

function Court({rank}: {rank: number}) {
  return <g>
    <path fill="currentColor" d="M2 77V56L26 42 15 12 78 9 87 60 98 64V77Z"/>
    <path fill="#d19033" d="M3 73 26 45 58 65 91 43 98 53V77H3Z"/>
    <path fill="#f7dba5" d="M40 13H72V28L80 35H72V45L57 47 56 58 33 42Z"/>
    <path fill="none" stroke="currentColor" strokeWidth="3" d="M59 25H69M65 27v3M66 39h6"/>
    {rank===13 && <path fill="currentColor" d="M41 28 54 41 65 35 74 39 68 41 64 39 57 43 73 45 69 56 50 51 38 42Z"/>}
    {rank===12 && <><path fill="#ca7e2e" d="M12 49Q39 32 22 11L51 9 43 49 29 59Z"/><circle cx="46" cy="37" r="5" fill="#fffae2"/></>}
    {rank===11 ? <path fill="#bf4331" d="M12 22Q25 -9 69 9L81 19Z"/> :
      <path fill="#dfa537" stroke="#fff0c2" strokeWidth="2" d="M23 20 15 3 33 11 39 1 51 11 63 1 69 11 84 3 76 20Z"/>}
    <path stroke="#fff4d7" strokeWidth="2" fill="#1c4b55" d="M2 76V58L22 46 57 69 91 54 98 62V77Z"/>
    <path fill="#ce4c38" d="M2 77 19 51 48 72 77 58 90 72 98 69V77Z"/>
    <path stroke="#ffda82" fill="none" strokeWidth="5" d="m9 75 12-16 23 17m17-4 16-7 9 10"/>
  </g>
}

export function CardPrint({card}: {card: PlayingCard}) {
  return <svg aria-hidden="true" className="card-print" viewBox="0 0 100 154"><CardMotif {...card}/></svg>
}

function CardMotif({rank,suit}: PlayingCard) {
  const rows = pipRows[rank]
  return <g fill="currentColor" textAnchor="middle" fontFamily="Georgia,serif">
    {rows ? rows.map((count,i) => {
      const y = 17 + i * 120 / (rows.length - 1)
      return (count === 2 ? [22,78] : count ? [50] : []).map(x=>
        <text key={x+'-'+y} x={x} y={y+11} fontSize={rank>8?33:39} transform={y>77?'rotate(180 '+x+' '+y+')':undefined}>{suit}</text>)
    }) : rank === 14 ? <>
      <path d="M50 2 97 77 50 152 3 77Z" fill="none" stroke="#c98e39" strokeWidth="2"/>
      <ellipse cx="50" cy="77" rx="44" ry="58" stroke="#c98e39" strokeDasharray="1.4 4.4" strokeWidth="7" fill="none"/>
      <text x="50" y="106" fontSize="100">{suit}</text>
      <path fill="#e3ac4d" d="m50 61 8 13-8 13-8-13Z"/>
    </> : <>
      <Court rank={rank}/><g transform="rotate(180 50 77)"><Court rank={rank}/></g>
      <rect x="1" y="1" width="98" height="152" rx="3" fill="none" stroke="#ab782f" strokeWidth="2"/>
    </>}
  </g>
}

function Chip({x,y,color,value}: {x:number; y:number; color:string; value:number}) {
  return <g transform={'translate('+x+' '+y+') rotate(-10)'}>
    <circle cy="6" r="37" fill="#25161c" opacity=".54"/>
    <circle cy="3" r="37" fill="#f6dfab"/>
    <circle r="37" fill={color}/>
    <circle r="32" fill="none" stroke="#fff4db" strokeWidth="10" strokeDasharray="10 15.13"/>
    <circle r="26" fill="none" stroke="#fff4db" strokeWidth="2"/>
    <text fill="#fffae7" y="8" fontSize="21" fontWeight="760">{value}</text>
  </g>
}

export function CardFan({mode}: {mode:'durak'|'poker'|'blackjack'}) {
  const ranks = mode==='poker' ? [10,11,12,13,14] : mode==='durak' ? [6,9,12,14] : [13,14]
  return <svg className="card-fan" viewBox="0 0 480 273" textAnchor="middle" aria-hidden="true">
    <defs>
      <filter id="card-shade" x="-25%" y="-25%" width="150%" height="160%">
        <feDropShadow dx="0" dy="5" stdDeviation="5" floodColor="#040c14" floodOpacity=".34"/>
      </filter>
      <pattern id="cross-weave" width="13" height="13" patternUnits="userSpaceOnUse">
        <path d="M0 0 13 13M0 13 13 0" stroke="#eab680" strokeWidth=".7"/>
      </pattern>
    </defs>
    {ranks.map((rank,i) => {
      const suit = mode==='poker' ? '♠' : (['♣','♥','♠','♦'] as const)[i]
      const angle=(i-(ranks.length-1)/2)*(ranks.length===2?25:15)
      const letter=['J','Q','K','A'][rank-11] ?? rank
      return <g key={rank} transform={'rotate('+angle+' 240 347) translate(177 27)'}>
        <g className="fan-card" color={'♥♦'.includes(suit)?'#ad2e33':'#102d38'} fill="currentColor">
          <rect width="126" y="2" height="180" fill="#d0b993" rx="10" filter="url(#card-shade)"/>
          <rect width="126" height="180" rx="10" fill="#fffcf0" stroke="#ebe2ce"/>
          {[0,180].map(a=><g key={a} transform={'rotate('+a+' 63 90)'}>
            <text x="19" y="30" fontSize={rank===10?23:28} fontWeight="800">{letter}</text>
            <text x="19" y="56" fontSize="26" fontFamily="Georgia,serif">{suit}</text>
          </g>)}
          <g transform="translate(29 38) scale(.68)"><CardMotif rank={rank} suit={suit}/></g>
        </g>
      </g>
    })}
    {mode==='durak' ? <g transform="translate(348 66) rotate(25 50 75)">
      <rect y="7" rx="9" width="106" height="157" fill="#d1b088" filter="url(#card-shade)"/>
      <rect rx="9" width="106" height="157" fill="#fff1d5"/>
      <rect x="5" y="5" width="96" height="147" rx="5" fill="#8d2f2e"/>
      <rect x="9" y="9" width="88" height="139" rx="3" fill="url(#cross-weave)" stroke="#ffe19e"/>
      <circle cx="53" cy="78" r="31" stroke="#f8c983" strokeWidth="2" fill="#8d2f2e"/>
      <text x="53" y="93" fill="#ffdfa1" fontSize="49" fontFamily="Georgia,serif">♦</text>
    </g> : <g transform={mode==='blackjack'?'translate(-50 0)':undefined}>
      <Chip x={354} y={205} value={10} color="#b63330"/>
      <Chip x={406} y={214} value={25} color="#1b4451"/>
      <Chip x={379} y={190} value={50} color="#b26817"/>
    </g>}
  </svg>
}

export function Crystal() {
  return <svg viewBox="0 0 100 90" aria-hidden="true">
    <path fill="#0ca494" d="M5 33 24 9H76L95 33 50 85Z"/>
    <path fill="#59ebd8" d="M5 33 24 9 30 33ZM70 33 76 9 95 33ZM30 33 50 9 70 33Z"/>
    <path fill="#d2fff1" d="M24 9 30 33 50 9ZM50 9 76 9 70 33Z"/>
    <path fill="#007b7d" d="M70 33H95L50 85Z"/>
    <path fill="#35cfba" d="M30 33H70L50 85Z"/>
    <path fill="#9affec" d="M30 33H48L50 85Z"/>
    <path fill="none" stroke="#bdfff2" strokeWidth="2" d="M5 33 24 9H76L95 33 50 85ZM5 33H95"/>
    <path fill="white" d="m26 0 3 13 12 4-12 3-3 14-4-14-12-3 12-4Z"/>
  </svg>
}

export function Cavern() {
  return <svg aria-hidden="true" className="cavern" viewBox="0 0 840 540" preserveAspectRatio="none">
    {[false,true].map(right=><g key={String(right)} transform={right?'translate(840 0) scale(-1 1)':undefined}>
      <path fill="#122a3f" d="M0 540V0H360L185 39 97 130 112 70 0 268 135 381 195 470 450 540Z"/>
      <path fill="#0a1b31" d="M0 540V0H218L92 58 58 160 42 110 0 300 95 415 194 519 430 540Z"/>
      <path fill="#274862" d="M0 0H165L43 32 0 170ZM0 382 96 461 68 480 224 540H0Z"/>
      <path fill="#177b85" d="M38 484 12 348 26 299 61 345 65 470 115 397 138 382 136 415 77 495Z"/>
      <path fill="#4bdbca" d="M26 299 61 345 40 360ZM115 397 138 382 136 415Z"/>
      <path fill="#219b9f" d="M26 299 40 360 12 348ZM40 360 61 345 65 470ZM115 397 136 415 77 495Z"/>
      <path fill="#0d2134" d="M0 447 165 507 224 540H0Z"/>
    </g>)}
  </svg>
}

export function ScoreArc({value}: {value: number}) {
  return <div className="score-arc" aria-label={value ? value+' з 21' : 'До 21 очка'}>
    <svg aria-hidden="true" viewBox="0 0 168 87" fill="none" strokeWidth="6">
      <path d="M7 84a77 77 0 0 1 154 0" stroke="#ffedde38" pathLength="21" strokeDasharray=".84 .16"/>
      <path d="M7 84a77 77 0 0 1 154 0" stroke={value>21?'#ff9780':'#ffd581'} pathLength="21" strokeDasharray={Math.min(value,21)+' 22'}/>
    </svg>
    <b>{value || 21}</b><small>{value>21?'Перебір':value===21?'Рівно 21':value?'з 21':'Ціль'}</small>
  </div>
}
