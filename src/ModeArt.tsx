import { useId, type CSSProperties } from 'react'
import { rouletteColor, wheelOrder } from '../shared/city.ts'
import type { Mode } from './Arcade.tsx'
import { CardMotif, CrystalFacets } from './TableArt.tsx'
import { CupsShowcase } from './CupsGame.tsx'
import './mode-art.css'

type CardMode = 'durak' | 'poker' | 'blackjack'
const star = 'M0-24Q2-2 18 0Q2 2 0 24Q-2 2-18 0Q-2-2 0-24Z'
const spade = 'M0-77C-16-47-70-26-70 11A38 38 0 0 0-5 38Q-9 65-31 74H31Q9 65 5 38A38 38 0 0 0 70 11C70-26 16-47 0-77Z'
const heart = 'M0 68C-23 43-72 9-72-28A39 39 0 0 1 0-48A39 39 0 0 1 72-28C72 9 23 43 0 68Z'

function Constellation() {
  return <>
    <g fill="none" stroke="#ffe8b1" strokeOpacity=".36" transform="rotate(-17 450 263)">
      <ellipse cx="450" cy="263" rx="500" ry="174"/>
      <ellipse cx="450" cy="263" rx="521" ry="184" strokeDasharray="2 12" strokeWidth="3"/>
      <ellipse cx="450" cy="263" rx="367" ry="267"/>
    </g>
    {[[77,147,1],[146,78,.46],[735,48,.55],[811,115,1.15],[854,238,.48],[196,302,.8],[648,157,.44]].map(([x,y,s])=>
      <g key={x} transform={`translate(${x} ${y}) scale(${s})`}>
        <path className="cover-spark" fill="#fff3be" d={star}/>
      </g>)}
  </>
}

function CardBack({id}: {id:string}) {
  return <>
    <linearGradient id={id} x2=".85" y2="1">
      <stop stopColor="#fc3844"/><stop offset=".42" stopColor="#b40932"/><stop offset="1" stopColor="#500f32"/>
    </linearGradient>
    <rect x="-118" y="-174" width="236" height="348" rx="13" fill={`url(#${id})`}/>
    <pattern id={id+'lace'} width="24" height="32" patternUnits="userSpaceOnUse">
      <path d="M0 16 12 0 24 16 12 32Z" stroke="#ffe7ad" opacity=".42" fill="none" strokeWidth="1.3"/>
      <circle cx="12" cy="16" r="1.7" fill="#ffe7ad"/>
    </pattern>
    <g stroke="#ffda8b" strokeWidth="3" fill="none">
      <rect x="-109" y="-165" width="218" height="330" rx="9"/>
      <rect x="-101" y="-157" width="202" height="314" rx="5" fill={`url(#${id}lace)`}/>
      {[0,180].map(a=><g key={a} transform={`rotate(${a})`}>
        <path d="M-101-77Q-75-146-18-157L0-136 18-157Q75-146 101-77M-101-57 0-132 101-57M-101-46 0-120 101-46"/>
        <path d="M-88-144H-61L-88-117ZM88-144H61L88-117ZM0-108 7-96 0-84-7-96Z" fill="#fff0b5"/>
      </g>)}
      <path d="M0-82 28-62 60-62 60-28 84 0 60 28 60 62 28 62 0 82-28 62-60 62-60 28-84 0-60-28-60-62-28-62Z" fill="#551228"/>
      <circle r="54"/><circle r="46" strokeWidth="4" strokeDasharray="2 5.225"/>
    </g>
    <path d="M0-39 8-16 28-28 16-8 39 0 16 8 28 28 8 16 0 39-8 16-28 28-16 8-39 0-16-8-28-28-8-16Z" fill="#ffe095"/>
    <path d="M0-16 10 0 0 16-10 0Z" fill="#a01334"/>
  </>
}

function Face({rank, red}: {rank:number;red:boolean}) {
  const shape = red ? heart : spade
  return <g color={red?'#c31934':'#101e3b'} fill="currentColor">
    {[0,180].map(angle=><g key={angle} transform={`rotate(${angle}) translate(-95 -130)`}>
      <text fontFamily="Georgia,serif" fontSize={rank===10?38:48} fontWeight="bold" textAnchor="middle">{['10','J','Q','K','A'][rank-10]}</text>
      <path transform="translate(0 24) scale(.215)" d={shape}/>
    </g>)}
    {rank===14 ? <>
      <g fill="none" stroke="#bf883d">
        <path d="M0-144 91 0 0 144-91 0Z" strokeWidth="2"/>
        <ellipse rx="94" ry="115" strokeWidth="5" strokeDasharray="1 6"/>
        <ellipse rx="86" ry="107"/>
      </g>
      <path d={shape} stroke="currentColor" strokeWidth="10"/>
      <path d={shape} stroke="#ffe29e" strokeWidth="2"/>
      <path d={star} fill="#ffe29e"/>
    </> : <g transform="translate(-68 -105) scale(1.36)"><CardMotif rank={rank} suit="♠"/></g>}
  </g>
}

function Deal({mode,id}: {mode:CardMode;id:string}) {
  const ranks = mode==='poker' ? [10,11,12,13,14] : mode==='durak' ? [14,0] : [13,14]
  return <>
    <linearGradient id={id+'paper'} x1="0" y1=".1" x2=".95" y2=".8">
      <stop stopColor="#ffdfa7"/><stop offset=".32" stopColor="#fffef4"/><stop offset="1" stopColor="#ffd99d"/>
    </linearGradient>
    {mode!=='poker' && [-1,1].map(side=>
      <path key={side} fill="#091630" opacity=".66" transform={`translate(${450+side*335} ${side<0?245:204}) rotate(${side*23}) scale(.38)`}
        d={mode==='durak'?spade:heart}/>)}
    {ranks.map((rank,i)=>{
      const angle = mode==='durak' ? (i===0?15:-15) : (i-(ranks.length-1)/2)*(mode==='poker'?12:27)
      return <g key={rank} className="cover-deal" style={{'--deal':angle+'deg','--lag':i*65+'ms'} as CSSProperties}>
        <g transform={`translate(${mode==='durak' ? (i===0 ? 515 : 428) : 450} ${mode==='durak'&&i===1?265:236}) scale(${mode==='poker' ? .86 : 1})`}>
          <rect x="-135" y="-170" width="270" height="380" rx="24" fill="#080e2c" opacity=".36"/>
          <rect x="-130" y="-177" width="260" height="370" rx="21" fill="#ce8953" stroke="#13132b" strokeWidth="6"/>
          <rect x="-130" y="-186" width="260" height="370" rx="21" fill={`url(#${id}paper)`} stroke="#13132b" strokeWidth="5"/>
          {rank ? <Face rank={rank} red={mode==='blackjack'&&rank===14}/> : <CardBack id={id+'back'}/>}
        </g>
      </g>
    })}
  </>
}

const pocketColors = { green:'#0b9871', red:'#d51e35', black:'#171426' }
function Wheel({id}: {id:string}) {
  const brass = `url(#${id}brass)`
  const bronze = `url(#${id}bronze)`
  const pearl = `url(#${id}pearl)`
  const step = 360/wheelOrder.length
  return <g transform="translate(480 243) rotate(-12) scale(.95)">
    <defs>
      <linearGradient id={id+'brass'}>
        {['#8a3713','#ffaf32','#fffbbe','#d68625','#8f3d0d','#ffcc52','#fff9bd','#e39425','#863611'].map((c,i)=>
          <stop key={i} offset={i/8} stopColor={c}/>)}
      </linearGradient>
      <radialGradient id={id+'bronze'} cx=".33" cy=".2" r=".81">
        <stop stopColor="#fffbc6"/><stop offset=".33" stopColor="#ffc13d"/>
        <stop offset=".49" stopColor="#dc761b"/><stop offset=".74" stopColor="#773110"/><stop offset="1" stopColor="#ffac37"/>
      </radialGradient>
      <radialGradient id={id+'pearl'} cx=".32" cy=".23" r=".79">
        <stop stopColor="#fff"/><stop offset=".55" stopColor="#fff8dc"/><stop offset=".93" stopColor="#c37d61"/><stop offset="1" stopColor="#ffda9d"/>
      </radialGradient>
    </defs>
    <ellipse cy="50" rx="355" ry="209" fill="#200c1b" stroke="#140e21" strokeWidth="6"/>
    <ellipse cy="28" rx="355" ry="209" fill="#642322" stroke={brass} strokeWidth="8"/>
    <g transform="scale(1 .59)">
      <circle r="357" fill="#54202b" stroke="#170e20" strokeWidth="8"/>
      <circle r="347" fill="none" stroke={brass} strokeWidth="12"/>
      <circle r="327" fill="#310e22" stroke="#a14a32" strokeWidth="5"/>
      <circle r="316" fill="none" stroke={brass} strokeWidth="6"/>
      <circle r="282" fill="#451728" stroke="#c17d3f" strokeWidth="4"/>
      <g className="cover-rotor">
        {wheelOrder.map((number,i)=><g key={number} transform={`rotate(${i*step})`}>
          <path d="M-23.55-277H23.55L15.6-184H-15.6Z" fill={pocketColors[rouletteColor(number)]} stroke="#ffcf77" strokeWidth="1.8"/>
          <text y="-235" fontFamily="Georgia,serif" fontWeight="bold" textAnchor="middle" fontSize="29" fill="#fff6da">{number}</text>
          <path d="M-18-221H18L14-188H-14Z" fill="#100a25" opacity=".44"/>
          <path d="M-18-221H18" stroke="#ffcb71" strokeWidth="3"/>
          <path d="M-15-181 0 0 0-181Z" fill="#c25b33" opacity=".44"/>
        </g>)}
      </g>
      <circle r="183" fill="none" stroke={brass} strokeWidth="8"/>
      <circle r="170" fill="none" stroke="#ec9a47" strokeWidth="2"/>
      <g className="cover-orbit">
        <g transform="translate(0 -298)">
          <g className="cover-pearl">
            <ellipse cy="11" rx="20" ry="20" fill="#0e0919" opacity=".66"/>
            <circle r="18" fill={pearl} stroke="#ffe9b2" strokeWidth="2"/>
            <circle cx="-7" cy="-7" r="5" fill="white"/>
          </g>
        </g>
      </g>
    </g>
    <g stroke="#361320" strokeWidth="4" strokeLinejoin="round">
      <ellipse rx="89" ry="49" fill="#180820" opacity=".65" cy="9" stroke="none"/>
      <ellipse rx="80" ry="44" fill={bronze}/>
      <path d="M-78-6Q-24-35-21-82H21Q24-35 78-6C78 42-78 42-78-6Z" fill={brass}/>
      <ellipse cy="-41" rx="44" ry="21" fill={bronze}/>
      <path d="M-22-40V-116H22V-40Q0-21-22-40Z" fill={brass}/>
      <g transform="translate(0 -89)">
        {[[-88,-37],[88,-37],[88,37],[-88,37]].map(([x,y])=>
          <g key={x+','+y}>
            <path d={`M0 0L${x} ${y}`} strokeWidth="17"/>
            <path d={`M0 0L${x} ${y}`} stroke="#ffaa29" strokeWidth="10"/>
            <path d={`M0 -3L${x} ${y-3}`} stroke="#fff3a4" strokeWidth="3"/>
            <circle cx={x} cy={y} r="16" fill={bronze}/>
          </g>)}
        <ellipse rx="36" ry="25" fill={bronze}/>
        <path d="M-15-16V-42H15V-16Q0-5-15-16Z" fill={brass}/>
        <circle cy="-57" r="31" fill={bronze}/>
      </g>
    </g>
    <g transform="translate(-15 -167)"><path className="cover-spark" d={star} fill="#fffce1"/></g>
  </g>
}

function Gems() {
  return <>
    {[-1,1].map(side=><g key={side} transform={`translate(${450+side*290} 204) rotate(${side*26}) scale(.4)`}>
      <g className="cover-shard"><g transform="translate(-200 -180) scale(4)"><CrystalFacets/></g></g>
    </g>)}
    <g transform="translate(450 230) rotate(-9)">
      <g className="cover-gem"><g transform="translate(-200 -180) scale(4)"><CrystalFacets/></g></g>
    </g>
  </>
}

export function ModeArt({mode}: {mode:Exclude<Mode,'board'>}) {
  const id = useId()
  return <div className="preview-art" aria-hidden="true">
    <svg className="cover-scene" viewBox="0 0 900 480">
      <Constellation/>
      {mode==='roulette' ? <Wheel id={id}/> :
        mode==='cups' ? <CupsShowcase/> :
        mode==='miner' ? <Gems/> : <g className="cover-hand"><Deal mode={mode} id={id}/></g>}
    </svg>
  </div>
}
