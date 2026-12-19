import { useEffect, useLayoutEffect, useState } from 'react'
import { Moon, Sun } from 'lucide-react'

const themes = [
  { id: 'light', label: 'Світла тема', Icon: Sun },
  { id: 'dark', label: 'Темна тема', Icon: Moon },
] as const
type Theme = (typeof themes)[number]['id']
const storageKey = 'kvartal-theme'

export function ThemePicker() {
  const [theme, setTheme] = useState<Theme>(() => document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light')
  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.theme = theme
    document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')!.content = theme
    document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content = getComputedStyle(root).getPropertyValue('--petrol').trim()
  }, [theme])
  useEffect(() => {
    function syncTheme(event: StorageEvent) {
      if (event.key === storageKey && (event.newValue === 'light' || event.newValue === 'dark')) setTheme(event.newValue)
    }
    window.addEventListener('storage', syncTheme)
    return () => window.removeEventListener('storage', syncTheme)
  }, [])
  function choose(next: Theme) {
    setTheme(next)
    try { localStorage.setItem(storageKey, next) } catch { /* The choice still applies to this tab. */ }
  }
  return <div className="theme-picker" role="group" aria-label="Тема сайту">
    {themes.map(({ id, label, Icon }) => <button type="button" key={id} aria-label={label} title={label}
      aria-pressed={theme === id} onClick={() => choose(id)}><Icon size={18} aria-hidden="true" /></button>)}
  </div>
}
