import { AboutContent } from "@/components/about-content"
import { Button } from "@/components/ui/button"
import { Link, createLazyFileRoute } from "@tanstack/react-router"
import { ArrowLeft, ArrowRight } from "lucide-react"

export const Route = createLazyFileRoute("/about")({
    component: RouteComponent
})

function RouteComponent() {
    return (
        <div className="flex h-screen flex-col overflow-y-auto bg-background">
            <div className="mx-auto w-full max-w-5xl px-6 py-10 md:px-10 md:py-16">
                {/* Back */}
                <div className="mb-16 md:mb-24">
                    <Link to="/">
                        <Button
                            variant="ghost"
                            size="sm"
                            className="-ml-2 gap-2 text-muted-foreground hover:text-foreground"
                        >
                            <ArrowLeft className="h-4 w-4" />
                            Back
                        </Button>
                    </Link>
                </div>

                {/* Hero — oversized, left-aligned, asymmetric */}
                <header className="mb-20 md:mb-32">
                    <p className="mb-8 font-medium text-muted-foreground text-sm uppercase tracking-[0.2em]">
                        About SilkChat
                    </p>
                    <h1 className="max-w-4xl font-bold text-5xl leading-[1.03] tracking-tight sm:text-6xl md:text-8xl">
                        One workspace for every AI model.
                    </h1>
                    <p className="mt-8 max-w-md text-muted-foreground text-xl leading-relaxed">
                        Built on a bet about what actually lasts.
                    </p>
                </header>

                {/* Editorial rows: label column + content column */}
                <div>
                    <AboutContent />

                    {/* CTA */}
                    <div className="flex flex-col items-start gap-4 border-border border-t py-16 sm:flex-row sm:items-center sm:justify-between md:py-20">
                        <p className="font-semibold text-2xl text-foreground tracking-tight">
                            Start a conversation.
                        </p>
                        <Link to="/personas/start">
                            <Button size="lg" className="gap-2">
                                Try it free
                                <ArrowRight className="h-4 w-4" />
                            </Button>
                        </Link>
                    </div>
                </div>
            </div>
        </div>
    )
}
