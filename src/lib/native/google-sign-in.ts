import { SocialLogin } from "@capgo/capacitor-social-login"
import { authClient } from "@/lib/auth-client"

let initialization: Promise<void> | null = null

const initializeGoogle = () => {
    initialization ??= SocialLogin.initialize({
        google: {
            // The web client's ID: Credential Manager mints the ID token for this audience,
            // which is the client Better Auth already verifies Google tokens against.
            webClientId: import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID,
            mode: "online",
            // Only the ID token is needed, so skip the access-token authorization step.
            skipAuthOnlyAuthorizationAfterSignIn: true
        }
    }).catch((error) => {
        initialization = null
        throw error
    })
    return initialization
}

export class NativeSignInCancelled extends Error {}

export class NativeSignInRefused extends Error {
    constructor(
        readonly code: string,
        message: string
    ) {
        super(message)
    }
}

/**
 * Google blocks OAuth inside WebViews, so the app signs in with Android's account picker and
 * hands the ID token to Better Auth. The session token comes back in `set-auth-token`, which
 * the auth client stores.
 */
export const signInWithNativeGoogle = async () => {
    await initializeGoogle()

    let idToken: string | null = null
    try {
        // The default scopes (openid, email, profile) are all sign-in needs. Passing any
        // `scopes` makes the plugin require a custom MainActivity.
        const { result } = await SocialLogin.login({ provider: "google", options: {} })
        idToken = result.responseType === "online" ? result.idToken : null
    } catch (error) {
        if ((error as { code?: string } | null)?.code === "USER_CANCELLED") {
            throw new NativeSignInCancelled()
        }
        throw error
    }
    if (!idToken) throw new Error("Google didn't return a sign-in token")

    const { error } = await authClient.signIn.social({
        provider: "google",
        idToken: { token: idToken }
    })
    if (error) throw new NativeSignInRefused(error.code ?? "", error.message ?? "")
}
