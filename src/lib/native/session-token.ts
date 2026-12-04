// The app's Better Auth session token. Android WebView storage persists with the app's data,
// and the boot script needs it synchronously, so this lives in localStorage rather than an
// async plugin store.
export const NATIVE_SESSION_TOKEN_KEY = "silkchat.session-token"

export const readNativeSessionToken = () => {
    try {
        return localStorage.getItem(NATIVE_SESSION_TOKEN_KEY)
    } catch {
        return null
    }
}

export const writeNativeSessionToken = (token: string | null) => {
    try {
        if (token) localStorage.setItem(NATIVE_SESSION_TOKEN_KEY, token)
        else localStorage.removeItem(NATIVE_SESSION_TOKEN_KEY)
    } catch {}
}
