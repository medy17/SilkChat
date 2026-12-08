import { Button } from "@/components/ui/button"
import { Link } from "@tanstack/react-router"
import { ArrowLeft } from "lucide-react"
import type { ReactNode } from "react"

// The public page around a legal document. Settings shows the same documents under About.
export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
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

                <h1 className="mb-6 font-bold text-3xl">{title}</h1>
                {children}
            </div>
        </div>
    )
}
