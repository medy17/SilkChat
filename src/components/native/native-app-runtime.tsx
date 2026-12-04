import { api } from "@/convex/_generated/api"
import { useSession } from "@/hooks/auth-hooks"
import { resyncPlayPurchases } from "@/lib/native/play-billing"
import { App } from "@capacitor/app"
import { SystemBars, SystemBarsStyle, registerPlugin } from "@capacitor/core"
import { useAction } from "convex/react"
import { useEffect, useRef } from "react"

// Implemented in android/app/src/main/java/.../AppChromePlugin.java: colours the strips the
// WebView is inset from (status bar, navigation bar, cutouts) to match the page.
const AppChrome = registerPlugin<{
    setBackground(options: { color: string }): Promise<void>
    getTopInset(): Promise<{ top: number }>
}>("AppChrome")

// Radix dialogs, sheets, vaul drawers and menus all close on Escape.
const OPEN_LAYER_SELECTOR = [
    '[role="dialog"][data-state="open"]',
    '[role="alertdialog"][data-state="open"]',
    '[role="menu"][data-state="open"]',
    '[role="listbox"][data-state="open"]',
    '[aria-modal="true"]'
].join(",")

const useBackButton = () => {
    useEffect(() => {
        const listener = App.addListener("backButton", ({ canGoBack }) => {
            if (document.querySelector(OPEN_LAYER_SELECTOR)) {
                const target = document.activeElement ?? document.body
                target.dispatchEvent(
                    new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true })
                )
                return
            }
            if (canGoBack) window.history.back()
            else void App.minimizeApp()
        })
        return () => {
            void listener.then((handle) => handle.remove())
        }
    }, [])
}

// Computed colours can come back as oklch(); a canvas normalizes any CSS colour to sRGB.
const toRgb = (color: string) => {
    const canvas = document.createElement("canvas")
    canvas.width = 1
    canvas.height = 1
    const context = canvas.getContext("2d")
    if (!context) return null
    context.fillStyle = color
    context.fillRect(0, 0, 1, 1)
    const [r = 0, g = 0, b = 0, a = 0] = context.getImageData(0, 0, 1, 1).data
    return a === 0 ? null : { r, g, b }
}

const readPageBackground = () => {
    for (const element of [document.body, document.documentElement]) {
        const rgb = toRgb(getComputedStyle(element).backgroundColor)
        if (rgb) return rgb
    }
    return null
}

const useSystemBarColour = () => {
    const lastColour = useRef<string | null>(null)
    useEffect(() => {
        const sync = () => {
            const rgb = readPageBackground()
            if (!rgb) return
            const color = `#${[rgb.r, rgb.g, rgb.b].map((part) => part.toString(16).padStart(2, "0")).join("")}`
            if (color === lastColour.current) return
            lastColour.current = color
            const luminance = (0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b) / 255
            void AppChrome.setBackground({ color }).catch(() => undefined)
            // Dark icons on a light page, light icons on a dark one.
            void SystemBars.setStyle({
                style: luminance > 0.5 ? SystemBarsStyle.Light : SystemBarsStyle.Dark
            }).catch(() => undefined)
        }

        sync()
        // Themes switch by class, data attribute or inline variables on <html>.
        const observer = new MutationObserver(() => requestAnimationFrame(sync))
        observer.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ["class", "style", "data-theme"]
        })
        const media = window.matchMedia("(prefers-color-scheme: dark)")
        media.addEventListener("change", sync)
        return () => {
            observer.disconnect()
            media.removeEventListener("change", sync)
        }
    }, [])
}

const usePlayPurchaseResync = () => {
    const { data: session } = useSession()
    const userId = session?.user?.id
    const verifyPurchase = useAction(api.google_play.verifyPurchase)
    const syncedFor = useRef<string | null>(null)

    useEffect(() => {
        if (!userId || syncedFor.current === userId) return
        syncedFor.current = userId
        void resyncPlayPurchases(verifyPurchase).catch(() => undefined)
    }, [userId, verifyPurchase])
}

/** Android-only behaviour the web gets from the browser: back navigation and bar colours. */
// The page runs under the hidden status bar; floating controls offset by --app-top-inset
// so they stay clear of the camera.
const useTopInset = () => {
    useEffect(() => {
        const sync = () =>
            void AppChrome.getTopInset()
                .then(({ top }) =>
                    document.documentElement.style.setProperty("--app-top-inset", `${top}px`)
                )
                .catch(() => undefined)
        sync()
        window.addEventListener("resize", sync)
        return () => window.removeEventListener("resize", sync)
    }, [])
}

export default function NativeAppRuntime() {
    useTopInset()
    useBackButton()
    useSystemBarColour()
    usePlayPurchaseResync()
    return null
}
