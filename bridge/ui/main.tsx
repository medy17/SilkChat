import "./styles.css"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { App } from "./app"
import { connect } from "./bridge"
import { TRAY } from "./platform"

const dark = matchMedia("(prefers-color-scheme: dark)")
const applyTheme = () => document.documentElement.classList.toggle("dark", dark.matches)
applyTheme()
dark.addEventListener("change", applyTheme)

const start = async () => {
    const api = await connect()
    return (
        <QueryClientProvider client={new QueryClient()}>
            <App api={api} initialSettings={await api.load()} />
        </QueryClientProvider>
    )
}

const root = createRoot(document.getElementById("root") as HTMLElement)
start().then(
    (app) => root.render(<StrictMode>{app}</StrictMode>),
    () =>
        root.render(
            <p role="alert" className="p-5 text-sm">
                Your settings couldn't be loaded. Quit Bridge from the {TRAY} and open it again.
            </p>
        )
)
