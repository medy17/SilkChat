import { corsRouter } from "convex-helpers/server/cors"
import { httpRouter } from "convex/server"
import { authComponent, createAuth } from "./auth"
import { chatPOST } from "./chat_http/post.route"
import { chatDELETE } from "./chat_http/stop.route"
import { completeDirectUpload, createDirectUpload } from "./direct_uploads"
import { falImageWebhook } from "./fal_webhooks"
import { googlePlayWebhook } from "./google_play_http"
import { lemonSqueezyWebhook } from "./lemon_squeezy_http"
import { NATIVE_APP_ORIGIN } from "./lib/auth_origins"
import { UPLOAD_POLICY_HEADER } from "./lib/file_constants"
import { getPrivateBlur } from "./private_blur"
import { transcribeAudio } from "./speech_to_text"
import { speakMessage, speechWorkerCallback } from "./text_to_speech"

const normalizeOrigin = (value?: string) => {
    if (!value) return undefined
    return value.startsWith("http://") || value.startsWith("https://") ? value : `https://${value}`
}

const http = httpRouter()
const isPrivateBlurEnabled = process.env.LOCAL_DISABLE_PRIVATE_BLUR !== "1"
// The Android app calls Better Auth here directly (the web goes through the site proxy), with
// its session as a bearer token.
authComponent.registerRoutesLazy(http, createAuth, {
    cors: { allowedOrigins: [NATIVE_APP_ORIGIN], exposedHeaders: ["set-auth-token"] }
})
const cors = corsRouter(http, {
    allowedOrigins: [
        normalizeOrigin(process.env.VITE_BETTER_AUTH_URL),
        normalizeOrigin(process.env.VERCEL_URL),
        "http://localhost:3000",
        "https://localhost:3000",
        NATIVE_APP_ORIGIN
    ].filter(Boolean) as string[],
    allowedHeaders: ["Content-Type", "Authorization", UPLOAD_POLICY_HEADER],
    exposedHeaders: [UPLOAD_POLICY_HEADER, "X-Silkchat-Accepted-Thread"],
    allowCredentials: true
})

cors.route({ path: "/speech", method: "POST", handler: speakMessage })
http.route({ path: "/speech/worker", method: "POST", handler: speechWorkerCallback })

http.route({
    path: "/webhooks/lemon-squeezy",
    method: "POST",
    handler: lemonSqueezyWebhook
})

http.route({
    path: "/webhooks/google-play",
    method: "POST",
    handler: googlePlayWebhook
})

http.route({
    path: "/webhooks/fal",
    method: "POST",
    handler: falImageWebhook
})

cors.route({
    path: "/chat",
    method: "POST",
    handler: chatPOST
})

cors.route({
    path: "/chat",
    method: "DELETE",
    handler: chatDELETE
})

cors.route({
    path: "/upload/create",
    method: "POST",
    handler: createDirectUpload
})

cors.route({
    path: "/upload/complete",
    method: "POST",
    handler: completeDirectUpload
})

// Speech-to-text route
cors.route({
    path: "/transcribe",
    method: "POST",
    handler: transcribeAudio
})

if (isPrivateBlurEnabled) {
    cors.route({
        path: "/private-blur",
        method: "GET",
        handler: getPrivateBlur
    })
}

export default http
