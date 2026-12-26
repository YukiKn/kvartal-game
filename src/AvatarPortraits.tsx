import { useId } from 'react'
import type { PortraitAvatarId } from '../shared/community.ts'

export const portraitLabels: Record<PortraitAvatarId, string> = {
  'portrait-fox': 'Лис-круп’є',
  'portrait-lion': 'Золотий лев',
  'portrait-joker': 'Джокер',
  'portrait-queen': 'Дама чирв',
  'portrait-cybercat': 'Неоновий кіт',
  'portrait-magnate': 'Магнат Кварталу',
  'portrait-owl': 'Нічна сова',
  'portrait-dragon': 'Смарагдовий дракон',
  'portrait-astronaut': 'Зоряний пілот',
  'portrait-samurai': 'Самурай',
  'portrait-detective': 'Детектив',
  'portrait-phantom': 'Фантом',
}

const palettes: Record<PortraitAvatarId, [string, string, string]> = {
  'portrait-fox': ['#ff9f4a', '#5a2232', '#170f2e'],
  'portrait-lion': ['#ffd15c', '#6e3d18', '#1b1126'],
  'portrait-joker': ['#8a5cff', '#2d1659', '#0d0c24'],
  'portrait-queen': ['#ff6384', '#5c1431', '#180d27'],
  'portrait-cybercat': ['#29e6b8', '#124663', '#09122b'],
  'portrait-magnate': ['#f4be55', '#1d3c52', '#0b132b'],
  'portrait-owl': ['#88c4ff', '#1c3468', '#0a1026'],
  'portrait-dragon': ['#36e39d', '#0f5446', '#071a24'],
  'portrait-astronaut': ['#6794ff', '#202b6e', '#080c24'],
  'portrait-samurai': ['#ff5668', '#52142b', '#0d0e22'],
  'portrait-detective': ['#f2c27a', '#3c2e2c', '#101528'],
  'portrait-phantom': ['#b994ff', '#31235c', '#090c20'],
}

function PortraitArtwork({ id }: { id: PortraitAvatarId }) {
  switch (id) {
    case 'portrait-fox':
      return <>
        <path d="M22 46 28 16 44 34Z" fill="#d95b2b"/>
        <path d="M74 46 68 16 52 34Z" fill="#d95b2b"/>
        <path d="M27 42 30 23 40 36Z" fill="#ffd9b3"/>
        <path d="M69 42 66 23 56 36Z" fill="#ffd9b3"/>
        <path d="M18 96 C20 74 34 68 48 68 C62 68 76 74 78 96Z" fill="#182246"/>
        <path d="M40 68 L48 84 L56 68Z" fill="#fff5e6"/>
        <path d="M43 74 L48 78 L53 74 L51 82 L48 79 L45 82Z" fill="#ff4d6d"/>
        <ellipse cx="48" cy="52" rx="25" ry="22" fill="#f27230"/>
        <path d="M23 52 C28 69 40 73 48 73 C56 73 68 69 73 52 C64 56 54 57 48 62 C42 57 32 56 23 52Z" fill="#fff4e3"/>
        <ellipse cx="38" cy="49" rx="3.8" ry="4.4" fill="#151933"/>
        <ellipse cx="58" cy="49" rx="3.8" ry="4.4" fill="#151933"/>
        <circle cx="39.3" cy="47.5" r="1.4" fill="#fff"/>
        <circle cx="59.3" cy="47.5" r="1.4" fill="#fff"/>
        <path d="M44 58 L52 58 L48 63Z" fill="#181b30"/>
        <path d="M48 63 Q45 66 42 64.5 M48 63 Q51 66 54 64.5" fill="none" stroke="#181b30" strokeWidth="1.8" strokeLinecap="round"/>
      </>
    case 'portrait-lion':
      return <>
        <path d="M48 12 62 20 75 18 76 34 84 46 76 60 76 74 60 78 48 86 36 78 20 74 20 60 12 46 20 34 21 18 34 20Z" fill="#b8621d"/>
        <path d="M48 18 60 25 70 24 72 37 78 48 71 59 69 70 57 73 48 79 39 73 27 70 25 59 18 48 24 37 26 24 36 25Z" fill="#e6942a"/>
        <circle cx="48" cy="52" r="22" fill="#f7c868"/>
        <ellipse cx="48" cy="60" rx="12" ry="9" fill="#ffebc2"/>
        <circle cx="39" cy="48" r="3.6" fill="#23160f"/>
        <circle cx="57" cy="48" r="3.6" fill="#23160f"/>
        <circle cx="40.3" cy="46.8" r="1.3" fill="#fff"/>
        <circle cx="58.3" cy="46.8" r="1.3" fill="#fff"/>
        <path d="M44 56 H52 L48 61Z" fill="#5e2a16"/>
        <path d="M35 29 L40 20 L48 27 L56 20 L61 29Z" fill="#ffe175" stroke="#9e5d10" strokeWidth="1.5" strokeLinejoin="round"/>
      </>
    case 'portrait-joker':
      return <>
        <path d="M18 96 C22 72 36 68 48 68 C60 68 74 72 78 96Z" fill="#2d1d57"/>
        <path d="M26 74 L48 80 L70 74 L62 88 L48 82 L34 88Z" fill="#ffd25a"/>
        <path d="M46 34 C35 17 20 20 17 34 C24 31 32 33 38 40Z" fill="#ff3e6c"/>
        <path d="M50 34 C61 17 76 20 79 34 C72 31 64 33 58 40Z" fill="#20d095"/>
        <circle cx="17" cy="34" r="4.5" fill="#ffd25a"/>
        <circle cx="79" cy="34" r="4.5" fill="#ffd25a"/>
        <ellipse cx="48" cy="53" rx="20" ry="22" fill="#fff3e6"/>
        <path d="M34 49 L40 44 L44 49 L40 54Z" fill="#4558ff"/>
        <path d="M52 49 L56 44 L62 49 L56 54Z" fill="#4558ff"/>
        <circle cx="48" cy="57" r="3.8" fill="#ff3e6c"/>
        <path d="M37 64 Q48 73 59 64" fill="none" stroke="#ff3e6c" strokeWidth="3" strokeLinecap="round"/>
        <path d="M32 35 Q48 28 64 35" fill="none" stroke="#ffd25a" strokeWidth="4" strokeLinecap="round"/>
      </>
    case 'portrait-queen':
      return <>
        <path d="M22 68 C22 36 32 22 48 22 C64 22 74 36 74 68 L76 84 L20 84Z" fill="#32112a"/>
        <path d="M20 96 C24 75 36 70 48 70 C60 70 72 75 76 96Z" fill="#b81f4c"/>
        <path d="M36 71 L48 83 L60 71Z" fill="#ffd8e4"/>
        <ellipse cx="48" cy="50" rx="19" ry="21" fill="#ffe1c9"/>
        <path d="M29 44 C34 28 62 28 67 44 C60 36 36 36 29 44Z" fill="#5e1b3c"/>
        <circle cx="40" cy="49" r="3.2" fill="#211229"/>
        <circle cx="56" cy="49" r="3.2" fill="#211229"/>
        <circle cx="41.2" cy="47.8" r="1.2" fill="#fff"/>
        <circle cx="57.2" cy="47.8" r="1.2" fill="#fff"/>
        <circle cx="34" cy="56" r="3.5" fill="#ff7d9e" opacity=".45"/>
        <circle cx="62" cy="56" r="3.5" fill="#ff7d9e" opacity=".45"/>
        <path d="M43 60 Q48 64 53 60" fill="none" stroke="#c92452" strokeWidth="2.4" strokeLinecap="round"/>
        <path d="M33 27 L39 14 L48 24 L57 14 L63 27Z" fill="#ffd666" stroke="#a66417" strokeWidth="1.6" strokeLinejoin="round"/>
        <path d="M48 19 C46 16 42 17 44 21 L48 24 L52 21 C54 17 50 16 48 19Z" fill="#ff3e6c"/>
      </>
    case 'portrait-cybercat':
      return <>
        <path d="M20 96 C23 73 36 68 48 68 C60 68 73 73 76 96Z" fill="#162140"/>
        <path d="M24 46 24 16 42 32Z" fill="#1b2c52" stroke="#29e6b8" strokeWidth="1.5"/>
        <path d="M72 46 72 16 54 32Z" fill="#1b2c52" stroke="#29e6b8" strokeWidth="1.5"/>
        <path d="M28 40 28 24 38 33Z" fill="#29e6b8" opacity=".7"/>
        <path d="M68 40 68 24 58 33Z" fill="#29e6b8" opacity=".7"/>
        <ellipse cx="48" cy="52" rx="24" ry="20" fill="#1e2d54" stroke="#64f0cc" strokeWidth="1.4"/>
        <rect x="27" y="42" width="42" height="14" rx="7" fill="#09132e" stroke="#29e6b8" strokeWidth="2"/>
        <rect x="33" y="46.5" width="11" height="5" rx="2.5" fill="#46ffce"/>
        <rect x="52" y="46.5" width="11" height="5" rx="2.5" fill="#46ffce"/>
        <path d="M45 61 H51 L48 64Z" fill="#ff66a6"/>
        <path d="M48 64 Q44 68 41 65 M48 64 Q52 68 55 65" fill="none" stroke="#9be9da" strokeWidth="1.8" strokeLinecap="round"/>
      </>
    case 'portrait-magnate':
      return <>
        <path d="M16 96 C20 71 34 66 48 66 C62 66 76 71 80 96Z" fill="#182242"/>
        <path d="M40 66 L48 84 L56 66Z" fill="#f7f8ff"/>
        <path d="M45 71 L51 71 L50 86 L48 89 L46 86Z" fill="#4558ff"/>
        <ellipse cx="48" cy="53" rx="19" ry="18" fill="#f7d3b5"/>
        <path d="M26 36 H70 V40 H26Z" fill="#141830"/>
        <rect x="32" y="14" width="32" height="24" rx="3" fill="#1c2242"/>
        <rect x="32" y="31" width="32" height="5" fill="#f5bb3d"/>
        <circle cx="58" cy="50" r="8" fill="rgba(130,220,255,0.22)" stroke="#f5bb3d" strokeWidth="2.2"/>
        <circle cx="38" cy="50" r="3" fill="#181c33"/>
        <circle cx="58" cy="50" r="3" fill="#181c33"/>
        <path d="M36 62 C41 56 46 61 48 59 C50 61 55 56 60 62 C56 66 51 64 48 62 C45 64 40 66 36 62Z" fill="#2e2124"/>
      </>
    case 'portrait-owl':
      return <>
        <path d="M22 96 C24 68 35 64 48 64 C61 64 72 68 74 96Z" fill="#283d73"/>
        <path d="M32 76 Q48 86 64 76 L62 96 H34Z" fill="#6888cc" opacity=".55"/>
        <path d="M24 38 22 20 38 30Z" fill="#324b8a"/>
        <path d="M72 38 74 20 58 30Z" fill="#324b8a"/>
        <ellipse cx="48" cy="50" rx="23" ry="22" fill="#3d599e"/>
        <circle cx="38" cy="49" r="11" fill="#e6eeff"/>
        <circle cx="58" cy="49" r="11" fill="#e6eeff"/>
        <circle cx="38" cy="49" r="6" fill="#ffd25a"/>
        <circle cx="58" cy="49" r="6" fill="#ffd25a"/>
        <circle cx="38" cy="49" r="3.4" fill="#121833"/>
        <circle cx="58" cy="49" r="3.4" fill="#121833"/>
        <circle cx="39.5" cy="47.2" r="1.3" fill="#fff"/>
        <circle cx="59.5" cy="47.2" r="1.3" fill="#fff"/>
        <path d="M44 55 L52 55 L48 64Z" fill="#f5a73d"/>
      </>
    case 'portrait-dragon':
      return <>
        <path d="M26 32 L18 14 L38 24Z" fill="#ffd25a"/>
        <path d="M70 32 L78 14 L58 24Z" fill="#ffd25a"/>
        <path d="M22 96 C26 71 38 66 48 66 C58 66 70 71 74 96Z" fill="#0d4a40"/>
        <path d="M36 69 Q48 75 60 69 L56 96 H40Z" fill="#6de8bf" opacity=".45"/>
        <path d="M24 52 C24 31 35 24 48 24 C61 24 72 31 72 52 C72 68 62 74 48 74 C34 74 24 68 24 52Z" fill="#18a879"/>
        <path d="M30 48 L43 45 L42 52 L32 54Z" fill="#ffdf6e"/>
        <path d="M66 48 L53 45 L54 52 L64 54Z" fill="#ffdf6e"/>
        <circle cx="37.5" cy="49.5" r="2.2" fill="#0b201e"/>
        <circle cx="58.5" cy="49.5" r="2.2" fill="#0b201e"/>
        <circle cx="43" cy="61" r="1.8" fill="#09382e"/>
        <circle cx="53" cy="61" r="1.8" fill="#09382e"/>
        <path d="M38 66 Q48 70 58 66" fill="none" stroke="#b8ffe4" strokeWidth="2" strokeLinecap="round"/>
      </>
    case 'portrait-astronaut':
      return <>
        <path d="M18 96 C22 72 34 68 48 68 C62 68 74 72 78 96Z" fill="#e8efff"/>
        <path d="M36 70 H60 V88 H36Z" fill="#324178" rx="4"/>
        <circle cx="43" cy="79" r="3" fill="#20d095"/>
        <circle cx="53" cy="79" r="3" fill="#ff5e7d"/>
        <circle cx="48" cy="46" r="25" fill="#f0f4ff" stroke="#b2c2f2" strokeWidth="2"/>
        <ellipse cx="48" cy="47" rx="18" ry="15" fill="#10183d"/>
        <path d="M36 39 Q46 34 57 38" fill="none" stroke="#6de8bf" strokeWidth="3" strokeLinecap="round" opacity=".75"/>
        <circle cx="41" cy="49" r="2.6" fill="#ffd97d"/>
        <circle cx="55" cy="49" r="2.6" fill="#ffd97d"/>
      </>
    case 'portrait-samurai':
      return <>
        <path d="M16 96 C20 71 34 67 48 67 C62 67 76 71 80 96Z" fill="#2a162b"/>
        <path d="M34 67 L48 82 L62 67" fill="none" stroke="#ff5668" strokeWidth="3"/>
        <ellipse cx="48" cy="52" rx="18" ry="19" fill="#f7d5bc"/>
        <path d="M22 44 C24 24 38 18 48 18 C58 18 72 24 74 44 L66 40 H30Z" fill="#1b1c36" stroke="#ff5668" strokeWidth="1.5"/>
        <path d="M48 18 L34 10 L48 25 L62 10Z" fill="#ffd25a"/>
        <path d="M30 54 H66 V64 C60 72 36 72 30 64Z" fill="#d92b4b"/>
        <circle cx="40" cy="47" r="3" fill="#171930"/>
        <circle cx="56" cy="47" r="3" fill="#171930"/>
        <path d="M35 42 L43 44 M61 42 L53 44" stroke="#171930" strokeWidth="2.2" strokeLinecap="round"/>
      </>
    case 'portrait-detective':
      return <>
        <path d="M16 96 C22 72 36 66 48 66 C60 66 74 72 80 96Z" fill="#4f3a2c"/>
        <path d="M38 67 L48 85 L58 67 L55 96 H41Z" fill="#e8cfa0"/>
        <ellipse cx="48" cy="54" rx="18" ry="17" fill="#f5cfa9"/>
        <path d="M20 40 C32 34 64 34 76 40 C68 44 28 44 20 40Z" fill="#32231e"/>
        <path d="M31 38 L35 20 Q48 24 61 20 L65 38Z" fill="#5e4030"/>
        <rect x="33" y="32" width="30" height="5" fill="#d99a45"/>
        <circle cx="40" cy="51" r="2.9" fill="#1c1926"/>
        <circle cx="56" cy="51" r="2.9" fill="#1c1926"/>
        <circle cx="64" cy="60" r="8" fill="rgba(165,230,255,0.22)" stroke="#e5b865" strokeWidth="2.4"/>
        <line x1="70" y1="66" x2="77" y2="73" stroke="#b07b32" strokeWidth="3.5" strokeLinecap="round"/>
      </>
    case 'portrait-phantom':
      return <>
        <path d="M20 96 C20 48 28 18 48 18 C68 18 76 48 76 96Z" fill="#2c2254"/>
        <path d="M28 96 C28 52 34 26 48 26 C62 26 68 52 68 96Z" fill="#15102e"/>
        <ellipse cx="48" cy="50" rx="16" ry="18" fill="#0d0b1f"/>
        <path d="M34 48 Q40 44 45 48 Q40 53 34 48Z" fill="#c9abff"/>
        <path d="M51 48 Q56 44 62 48 Q56 53 51 48Z" fill="#c9abff"/>
        <circle cx="39.5" cy="48.5" r="1.8" fill="#ffffff"/>
        <circle cx="56.5" cy="48.5" r="1.8" fill="#ffffff"/>
        <path d="M35 66 Q48 74 61 66" fill="none" stroke="#8a70e2" strokeWidth="2.2" strokeLinecap="round" opacity=".75"/>
      </>
  }
}

export function AvatarPortrait({ id }: { id: PortraitAvatarId }) {
  const uid = useId()
  const [glow, mid, deep] = palettes[id]
  return (
    <svg className="avatar-portrait-svg" viewBox="0 0 96 96" aria-hidden="true">
      <defs>
        <radialGradient id={`${uid}-bg`} cx="35%" cy="22%" r="82%">
          <stop offset="0%" stopColor={glow} stopOpacity="0.92" />
          <stop offset="52%" stopColor={mid} />
          <stop offset="100%" stopColor={deep} />
        </radialGradient>
      </defs>
      <rect width="96" height="96" fill={`url(#${uid}-bg)`} />
      <circle cx="78" cy="18" r="22" fill={glow} opacity="0.18" />
      <PortraitArtwork id={id} />
    </svg>
  )
}
