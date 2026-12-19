// Apply the saved scheme before the first paint, even on a slow LAN.
{
  let theme
  try { theme = localStorage.getItem('kvartal-theme') } catch {}
  if (theme !== 'dark' && theme !== 'light') {
    theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  document.documentElement.dataset.theme = theme
  document.querySelector('meta[name="color-scheme"]').content = theme
}
