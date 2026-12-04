import { IS_NATIVE_APP, appUrl } from "./platform"
import { readNativeSessionToken } from "./session-token"

/**
 * `fetch` for the site's own `/api/*` routes. On the web it's a plain same-origin request
 * with cookies; in the app it targets the site and carries the session as a bearer token.
 */
export const appFetch = (path: string, init?: RequestInit) => {
    if (!IS_NATIVE_APP) return fetch(path, init)
    const headers = new Headers(init?.headers)
    const token = readNativeSessionToken()
    if (token && !headers.has("authorization")) headers.set("authorization", `Bearer ${token}`)
    return fetch(appUrl(path), { ...init, headers })
}
