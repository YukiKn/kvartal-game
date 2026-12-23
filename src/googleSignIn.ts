import { initializeApp, type FirebaseOptions } from 'firebase/app'
import { browserPopupRedirectResolver, GoogleAuthProvider, inMemoryPersistence, initializeAuth, signInWithPopup, signOut, type Auth } from 'firebase/auth'

let auth: Auth | undefined

export async function googleToken(config: FirebaseOptions) {
  auth ??= initializeAuth(initializeApp(config, 'kvartal-google'), {
    persistence: inMemoryPersistence,
    popupRedirectResolver: browserPopupRedirectResolver,
  })
  auth.languageCode = 'uk'
  const provider = new GoogleAuthProvider()
  provider.setCustomParameters({ prompt: 'select_account' })
  const { user } = await signInWithPopup(auth, provider)
  try {
    return await user.getIdToken()
  } finally {
    await signOut(auth)
  }
}
