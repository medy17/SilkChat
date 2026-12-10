import { SettingsHopLink } from "@/components/settings/settings-hop"
import { getLastChatRoute } from "@/lib/last-chat-route"
import { cn } from "@/lib/utils"
import { type LinkProps, useNavigate } from "@tanstack/react-router"
import { ArrowLeft } from "lucide-react"
import { Button, buttonVariants } from "../ui/button"

const backButtonClass = "gap-2 text-muted-foreground hover:text-foreground"

export function SettingsBackButton() {
    const navigate = useNavigate()

    return (
        <Button
            type="button"
            variant="ghost"
            size="sm"
            className={backButtonClass}
            onClick={() => navigate({ href: getLastChatRoute() })}
        >
            <ArrowLeft className="h-4 w-4" />
            Back
        </Button>
    )
}

// Back from a guide to the settings page that links to it, like a section's back button.
export function SettingsPageBackLink({
    label,
    ...link
}: { label: string } & Pick<LinkProps, "to" | "search">) {
    return (
        <SettingsHopLink
            {...link}
            className={cn(buttonVariants({ variant: "ghost", size: "sm" }), backButtonClass)}
        >
            <ArrowLeft className="h-4 w-4" />
            {label}
        </SettingsHopLink>
    )
}
