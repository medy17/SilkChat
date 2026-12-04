import handler, { createServerEntry } from "@tanstack/react-start/server-entry"
import { restoreConfiguredHttpsOrigin } from "@/lib/forwarded-request"
import { withNativeAppCors } from "@/lib/native-app-cors"

export default createServerEntry({
    fetch(request) {
        return withNativeAppCors(
            restoreConfiguredHttpsOrigin(request, process.env.DEV_PUBLIC_URL),
            (nextRequest) => handler.fetch(nextRequest)
        )
    }
})
