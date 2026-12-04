import { convexClient } from "@convex-dev/better-auth/client/plugins"
import { createAuthClient } from "better-auth/react"
import { adminClient } from "better-auth/client/plugins"
import { IS_NATIVE_APP, nativeAuthOrigin } from "@/lib/native/platform"
import { readNativeSessionToken, writeNativeSessionToken } from "@/lib/native/session-token"

// The app can't hold the site's cookies (they'd be third-party to https://localhost), so it
// keeps the session token the server returns in `set-auth-token` and sends it as a bearer.
const nativeAuthOptions = IS_NATIVE_APP
    ? {
          baseURL: `${nativeAuthOrigin()}/api/auth`,
          fetchOptions: {
              auth: {
                  type: "Bearer" as const,
                  token: () => readNativeSessionToken() ?? undefined
              },
              onSuccess: (context: {
                  data: unknown
                  response: Response
                  request: { url: string | URL }
              }) => {
                  const token = context.response.headers.get("set-auth-token")
                  if (token) {
                      writeNativeSessionToken(token)
                      return
                  }
                  const path = new URL(String(context.request.url)).pathname
                  // Signed out, or the session expired server-side: the next launch should
                  // boot straight to the signed-out view.
                  if (
                      path.endsWith("/sign-out") ||
                      (path.endsWith("/get-session") && context.data === null)
                  ) {
                      writeNativeSessionToken(null)
                  }
              }
          }
      }
    : {}

export const authClient = createAuthClient({
    ...nativeAuthOptions,
    plugins: [convexClient(), adminClient()],
    sessionOptions: {
        // Better Auth currently double-fetches /get-session on window focus.
        refetchOnWindowFocus: false
    }
})
