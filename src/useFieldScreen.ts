import { useEffect, useState } from 'react'

export function useFieldScreen() {
  const [expanded, setExpanded] = useState(false)
  const label = expanded ? 'Згорнути поле' : 'На весь екран'
  function restore() {
    setExpanded(false)
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
  }
  function toggle() {
    if (expanded) return restore()
    setExpanded(true)
    // Embedded browsers and iPhones may only support the in-page layout.
    if (document.fullscreenEnabled) void document.documentElement.requestFullscreen().catch(() => {})
  }
  useEffect(() => {
    if (!expanded) return
    const root = document.documentElement
    root.classList.add('field-expanded')
    window.scrollTo(0, 0)
    function sync() {
      if (!document.fullscreenElement) setExpanded(false)
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) restore()
    }
    document.addEventListener('fullscreenchange', sync)
    document.addEventListener('keydown', escape)
    return () => {
      root.classList.remove('field-expanded')
      document.removeEventListener('fullscreenchange', sync)
      document.removeEventListener('keydown', escape)
    }
  }, [expanded])
  return { expanded, label, toggle, restore }
}
