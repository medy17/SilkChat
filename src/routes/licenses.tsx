import { createFileRoute } from "@tanstack/react-router"

const CANONICAL_URL = "https://silkchat.dev/licenses"

export const Route = createFileRoute("/licenses")({
    head: () => ({
        meta: [{ title: "Open Source Licenses · SilkChat" }],
        links: [{ rel: "canonical", href: CANONICAL_URL }]
    })
})
