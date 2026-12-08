import { AnimatedCollapsible } from "@/components/ui/animated-collapsible"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"
import { useQuery } from "@tanstack/react-query"
import { Link, createLazyFileRoute } from "@tanstack/react-router"
import { ArrowLeft, ChevronDown } from "lucide-react"
import { type ReactNode, useState } from "react"
import type { ThirdPartyLicense } from "../../scripts/third-party-licenses-plugin.ts"

export const Route = createLazyFileRoute("/licenses")({
    component: LicensesPage
})

const REPOSITORY_URL = "https://github.com/medy17/silkchat"
const PLACEHOLDER_ROWS = 24

const fetchLicenses = async (): Promise<ThirdPartyLicense[]> => {
    const response = await fetch("/third-party-licenses.json")
    if (!response.ok) throw new Error(`Failed to load licenses: ${response.status}`)
    return response.json()
}

function LicensesPage() {
    const { data: licenses, isError } = useQuery({
        queryKey: ["third-party-licenses"],
        queryFn: fetchLicenses,
        staleTime: Number.POSITIVE_INFINITY
    })

    return (
        <div className="flex h-dvh flex-col overflow-y-auto bg-background">
            <div className="container mx-auto px-4 py-12 md:py-24 lg:max-w-4xl">
                <div className="mb-6 flex items-center gap-4">
                    <Button
                        asChild
                        variant="ghost"
                        size="sm"
                        className="gap-2 text-muted-foreground hover:text-foreground"
                    >
                        <Link to="/">
                            <ArrowLeft className="h-4 w-4" />
                            Back
                        </Link>
                    </Button>
                </div>

                <h1 className="mb-6 font-bold text-3xl">Open Source Licenses</h1>
                <div className="mb-8 space-y-4 text-muted-foreground">
                    <p>
                        SilkChat is free software under the{" "}
                        <ExternalLink href={`${REPOSITORY_URL}/blob/main/LICENSE`}>
                            GNU Affero General Public License v3.0
                        </ExternalLink>
                        , and its source code is{" "}
                        <ExternalLink href={REPOSITORY_URL}>on GitHub</ExternalLink>.
                    </p>
                    <p>It is built with the work of the people and projects below.</p>
                </div>

                {isError ? (
                    <p className="text-muted-foreground">
                        The list couldn't be loaded. Refresh the page to try again.
                    </p>
                ) : licenses ? (
                    <Card className="gap-0 overflow-hidden py-0 shadow-none">
                        <ul>
                            {licenses.map((entry) => (
                                <LicenseRow
                                    key={`${entry.name}:${entry.license}:${entry.url}`}
                                    entry={entry}
                                />
                            ))}
                        </ul>
                    </Card>
                ) : (
                    <LicenseListPlaceholder />
                )}
            </div>
        </div>
    )
}

function LicenseRow({ entry }: { entry: ThirdPartyLicense }) {
    const { name, packageCount, license, url, paragraphs } = entry
    const [open, setOpen] = useState(false)
    // Mounted on first open, so the page doesn't carry every license text.
    const [opened, setOpened] = useState(false)

    return (
        <li className="border-t first:border-t-0">
            <button
                type="button"
                aria-expanded={open}
                onClick={() => {
                    setOpened(true)
                    setOpen((current) => !current)
                }}
                className="flex w-full items-center gap-3 px-4 py-3 text-left outline-none transition-colors hover:bg-muted/40 focus-visible:bg-muted/40"
            >
                <span className="min-w-0 flex-1">
                    <span
                        className={cn(
                            "block font-medium text-sm leading-5",
                            open ? "break-words" : "truncate"
                        )}
                    >
                        {name}
                    </span>
                    <span className="block truncate text-muted-foreground text-xs">
                        {license}
                        {packageCount > 1 && ` · ${packageCount} packages`}
                    </span>
                </span>
                <ChevronDown
                    aria-hidden="true"
                    className={cn(
                        "size-4 shrink-0 text-muted-foreground transition-transform",
                        open && "rotate-180"
                    )}
                />
            </button>
            <AnimatedCollapsible open={open}>
                <div
                    inert={!open}
                    className="space-y-4 px-4 pt-1 pb-4 text-muted-foreground text-sm"
                >
                    {opened && url && (
                        <p className="break-words">
                            <ExternalLink href={url}>{url.replace("https://", "")}</ExternalLink>
                        </p>
                    )}
                    {opened &&
                        paragraphs.map((paragraph, index) => (
                            <p key={index} className="whitespace-pre-line break-words">
                                {paragraph}
                            </p>
                        ))}
                </div>
            </AnimatedCollapsible>
        </li>
    )
}

function LicenseListPlaceholder() {
    return (
        <div role="status" aria-busy="true">
            <span className="sr-only">Loading</span>
            <Card aria-hidden="true" className="gap-0 overflow-hidden py-0 shadow-none">
                {Array.from({ length: PLACEHOLDER_ROWS }, (_, index) => (
                    <div key={index} className="border-t px-4 py-3 first:border-t-0">
                        <div className="flex h-5 items-center">
                            <Skeleton className="h-4 w-48 max-w-full" />
                        </div>
                        <div className="flex h-4 items-center">
                            <Skeleton className="h-3 w-12" />
                        </div>
                    </div>
                ))}
            </Card>
        </div>
    )
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
    return (
        <a
            href={href}
            className="text-primary hover:underline"
            target="_blank"
            rel="noopener noreferrer"
        >
            {children}
        </a>
    )
}
