import { lazy, Suspense, type ComponentType } from 'react'

// Keep navigation, dialogs and the socket mounted while a feature downloads.
export function deferred<P extends object>(load: () => Promise<ComponentType<P>>) {
  const Feature = lazy(async () => {
    try {
      return { default: await load() }
    } catch (error) {
      console.error('Не вдалося завантажити модуль', error)
      return { default: () => <div role="alert" className="inline-error">
        Не вдалося завантажити цей розділ.
        <button className="button secondary" onClick={() => location.reload()}>Оновити сторінку</button>
      </div> }
    }
  })
  return function Deferred(props: P) {
    return <Suspense fallback={<div role="status" className="club-empty">Завантажуємо…</div>}>
      <Feature {...props} />
    </Suspense>
  }
}
