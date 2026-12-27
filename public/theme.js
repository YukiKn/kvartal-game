// Apply the saved scheme before the first paint, even on a slow LAN.
{
  let theme
  try { theme = localStorage.getItem('kvartal-theme') } catch {}
  if (theme !== 'dark' && theme !== 'light') {
    theme = 'dark'
  }
  document.documentElement.dataset.theme = theme
  const scheme = document.querySelector('meta[name="color-scheme"]')
  if (scheme) scheme.content = theme
  const themeColor = document.querySelector('meta[name="theme-color"]')
  if (themeColor) themeColor.content = theme === 'light' ? '#fbfaf7' : '#0d0f12'
}
