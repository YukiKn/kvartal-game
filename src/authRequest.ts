export function describeAuthError(failure: unknown) {
  const code = failure && typeof failure === 'object' && 'code' in failure ? String(failure.code) : ''
  if (code === 'auth/email-already-in-use') return 'Ця пошта вже зареєстрована. Увійдіть у профіль.'
  if (code === 'auth/invalid-email') return 'Перевірте адресу електронної пошти.'
  if (code === 'auth/weak-password') return 'Пароль має містити щонайменше 10 символів.'
  if (code === 'auth/too-many-requests') return 'Забагато спроб. Спробуйте трохи пізніше.'
  if (code === 'auth/network-request-failed') return 'Не вдалося з’єднатися з сервісом. Перевірте інтернет.'
  if (code === 'auth/invalid-credential' || code === 'auth/user-not-found' || code === 'auth/wrong-password') return 'Електронна пошта або пароль неправильні.'
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return 'Вхід через Google скасовано.'
  if (code === 'auth/popup-blocked') return 'Дозвольте спливні вікна для «Кварталу» і повторіть вхід через Google.'
  if (code === 'auth/account-exists-with-different-credential') return 'Ця пошта вже прив’язана до профілю. Увійдіть за паролем.'
  if (code.startsWith('auth/')) return 'Вхід через Google тимчасово недоступний. Спробуйте увійти поштою.'
  if (failure instanceof TypeError) return 'Не вдалося з’єднатися із сервером «Кварталу». Перевірте інтернет і повторіть спробу.'
  return failure instanceof Error ? failure.message : 'Не вдалося виконати запит. Спробуйте ще раз.'
}

export async function request<T>(path: string, body?: unknown, method?: string): Promise<T> {
  const response = await fetch(`/api/auth${path}`, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    headers: body instanceof FormData || body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
  })
  const result = await response.json() as T & { error?: string }
  if (!response.ok) {
    const failure=new Error(result.error ?? 'Не вдалося виконати запит.')
    Object.assign(failure,{status:response.status})
    throw failure
  }
  return result
}
