import { useId, type CSSProperties } from 'react'
import { rouletteColor, wheelOrder } from '../shared/city.ts'
import type { Mode } from './Modes.tsx'
import { CardMotif, CrystalFacets } from './TableArt.tsx'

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

function CupsShowcase() {
  const uid = useId()
  return (
    <svg
      className="cups-showcase"
      viewBox="0 0 420 225"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={`${uid}-spot`} cx="50%" cy="58%" r="52%">
          <stop offset="0%" stopColor="#f5d17d" stopOpacity="0.22" />
          <stop offset="65%" stopColor="#1b5e4d" stopOpacity="0.1" />
          <stop offset="100%" stopColor="#092925" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${uid}-cup`} x1="0" y1="0" x2="1" y2="0.12">
          <stop offset="0%" stopColor="#4f1825" />
          <stop offset="24%" stopColor="#8e2c3f" />
          <stop offset="46%" stopColor="#ae3d50" />
          <stop offset="75%" stopColor="#6a1e2f" />
          <stop offset="100%" stopColor="#3c111c" />
        </linearGradient>
        <linearGradient id={`${uid}-brass`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#8b6428" />
          <stop offset="28%" stopColor="#f4d585" />
          <stop offset="52%" stopColor="#fff1c2" />
          <stop offset="80%" stopColor="#c79742" />
          <stop offset="100%" stopColor="#77521d" />
        </linearGradient>
        <radialGradient id={`${uid}-coin`} cx="38%" cy="32%" r="68%">
          <stop offset="0%" stopColor="#fff8d4" />
          <stop offset="45%" stopColor="#f4cb6b" />
          <stop offset="85%" stopColor="#c88d31" />
          <stop offset="100%" stopColor="#94621b" />
        </radialGradient>
      </defs>

      {/* Table glow and brass arc */}
      <ellipse cx="210" cy="166" rx="186" ry="44" fill={`url(#${uid}-spot)`} />
      <ellipse cx="210" cy="176" rx="176" ry="27" fill="none" stroke="#e4c273" strokeOpacity="0.24" strokeDasharray="4 6" />

      {/* Shadows on the felt */}
      <ellipse cx="92" cy="175" rx="44" ry="12" fill="#041917" opacity="0.58" />
      <ellipse cx="210" cy="179" rx="40" ry="11" fill="#041917" opacity="0.45" />
      <ellipse cx="328" cy="175" rx="44" ry="12" fill="#041917" opacity="0.58" />

      {/* Left cup */}
      <g transform="translate(36 62) scale(0.93)">
        <path d="M31 24 C31 19 89 19 89 24 L103 108 C103 118 17 118 17 108 Z" fill={`url(#${uid}-cup)`} stroke="#d2ab5d" strokeOpacity="0.5" strokeWidth="1.2" />
        <ellipse cx="60" cy="23" rx="29" ry="8.5" fill="#7c2436" stroke={`url(#${uid}-brass)`} strokeWidth="2.4" />
        <path d="M27.8 43 C44 48.5 76 48.5 92.2 43 L93.2 49 C76 54.5 44 54.5 26.8 49 Z" fill={`url(#${uid}-brass)`} />
        <path d="M60 61 L69 72 L60 83 L51 72 Z" fill="none" stroke="#f3d284" strokeOpacity="0.7" strokeWidth="1.4" />
        <path d="M17.2 103 C38 112 82 112 102.8 103 L104 110 C82 120 38 120 16 110 Z" fill={`url(#${uid}-brass)`} />
      </g>

      {/* Right cup */}
      <g transform="translate(272 62) scale(0.93)">
        <path d="M31 24 C31 19 89 19 89 24 L103 108 C103 118 17 118 17 108 Z" fill={`url(#${uid}-cup)`} stroke="#d2ab5d" strokeOpacity="0.5" strokeWidth="1.2" />
        <ellipse cx="60" cy="23" rx="29" ry="8.5" fill="#7c2436" stroke={`url(#${uid}-brass)`} strokeWidth="2.4" />
        <path d="M27.8 43 C44 48.5 76 48.5 92.2 43 L93.2 49 C76 54.5 44 54.5 26.8 49 Z" fill={`url(#${uid}-brass)`} />
        <path d="M60 61 L69 72 L60 83 L51 72 Z" fill="none" stroke="#f3d284" strokeOpacity="0.7" strokeWidth="1.4" />
        <path d="M17.2 103 C38 112 82 112 102.8 103 L104 110 C82 120 38 120 16 110 Z" fill={`url(#${uid}-brass)`} />
      </g>

      {/* Golden Kvartal coin under middle cup */}
      <g transform="translate(172 146)">
        <ellipse cx="38" cy="23" rx="34" ry="15" fill="#f7cf6c" opacity="0.22" />
        <path d="M12 20v5.5c0 6.5 11.6 11.7 26 11.7s26-5.2 26-11.7V20H12Z" fill="#a87220" />
        <ellipse cx="38" cy="20" rx="26" ry="11.7" fill={`url(#${uid}-coin)`} stroke="#ffebb0" strokeWidth="1.5" />
        <ellipse cx="38" cy="20" rx="20" ry="8.6" fill="none" stroke="#99641a" strokeWidth="1.1" strokeDasharray="2.3 1.7" />
        <text x="38" y="24.2" textAnchor="middle" fill="#6b420c" fontSize="14" fontWeight="800" fontFamily="var(--display), sans-serif">◎</text>
      </g>

      {/* Center cup slightly lifted to reveal the coin */}
      <g className="cups-showcase-lifted" transform="translate(150 22) rotate(-7 60 66)">
        <path d="M31 24 C31 19 89 19 89 24 L103 108 C103 118 17 118 17 108 Z" fill={`url(#${uid}-cup)`} stroke="#f5d585" strokeOpacity="0.85" strokeWidth="1.5" />
        <ellipse cx="60" cy="23" rx="29" ry="8.5" fill="#8b293b" stroke={`url(#${uid}-brass)`} strokeWidth="2.5" />
        <path d="M27.8 43 C44 48.5 76 48.5 92.2 43 L93.2 49 C76 54.5 44 54.5 26.8 49 Z" fill={`url(#${uid}-brass)`} />
        <path d="M60 61 L69 72 L60 83 L51 72 Z" fill="none" stroke="#f7dc96" strokeOpacity="0.85" strokeWidth="1.5" />
        <circle cx="60" cy="72" r="2.6" fill="#fbe4aa" />
        <path d="M17.2 103 C38 112 82 112 102.8 103 L104 110 C82 120 38 120 16 110 Z" fill={`url(#${uid}-brass)`} />
      </g>
    </svg>
  )
}
