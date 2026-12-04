import { NATIVE_APP_ORIGIN } from "@/convex/lib/auth_origins"

/**
 * The Android app calls the site's `/api/*` routes from its own origin with a bearer token,
 * so those routes answer its preflights and expose the rotated session token. Cookies are
 * SameSite=Lax, so allowing this origin never lets it ride a browser's web session.
 */
export const withNativeAppCors = async (
    request: Request,
    handle: (request: Request) => Promise<Response> | Response
): Promise<Response> => {
    if (
        request.headers.get("origin") !== NATIVE_APP_ORIGIN ||
        !new URL(request.url).pathname.startsWith("/api/")
    ) {
        return handle(request)
    }

    const corsHeaders: Record<string, string> = {
        "Access-Control-Allow-Origin": NATIVE_APP_ORIGIN,
        "Access-Control-Allow-Credentials": "true",
        "Access-Control-Expose-Headers": "set-auth-token",
        Vary: "Origin"
    }

    if (request.method === "OPTIONS") {
        return new Response(null, {
            status: 204,
            headers: {
                ...corsHeaders,
                "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
                "Access-Control-Allow-Headers":
                    request.headers.get("access-control-request-headers") ??
                    "authorization, content-type",
                "Access-Control-Max-Age": "600"
            }
        })
    }

    const response = await handle(request)
    const headers = new Headers(response.headers)
    for (const [name, value] of Object.entries(corsHeaders)) headers.set(name, value)
    return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers
    })
}
