"use client"

import { Link, useRouter } from "@tanstack/react-router"
import { useState } from "react"
import { useQuery } from "convex/react"
import { api } from "@/convex/_generated/api"
import { ImpersonationPicker } from "@/components/auth/impersonation"
import { switchImpersonation } from "@/lib/impersonation-client"
import { toast } from "sonner"
import {
    ArrowLeft,
    Info,
    Loader2,
    LogOutIcon,
    SettingsIcon,
    UserIcon,
    UserRoundSearch
} from "lucide-react"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger
} from "@/components/ui/dropdown-menu"
import { useSession } from "@/hooks/auth-hooks"
import { authClient } from "@/lib/auth-client"
import { HEADER_POPOVER_SIDE_OFFSET } from "@/lib/header-toolbar-slot"
import { queryClient } from "@/providers"

// "Ahmed's Profile" by first name; while impersonating, the row says whose account this is.
const getProfileLabel = (name: string | null | undefined, isImpersonating: boolean) => {
    const firstName = name?.trim().split(/\s+/)[0]
    if (isImpersonating) return `Impersonating ${firstName || "User"}`
    return firstName ? `${firstName}'s Profile` : "Your Profile"
}

export function UserButton() {
    const { data: session, isPending } = useSession()
    const router = useRouter()
    const [impersonationOpen, setImpersonationOpen] = useState(false)
    const currentUser = useQuery(api.auth.getCurrentUser, session?.user ? {} : "skip")

    if (isPending) {
        return (
            <div className="flex h-8 w-8 items-center justify-center rounded-md">
                <Loader2 className="h-4 w-4 animate-spin" />
            </div>
        )
    }

    if (!session?.user) {
        return (
            <Button
                variant="outline"
                onClick={() =>
                    router.navigate({ to: "/auth/$pathname", params: { pathname: "sign-in" } })
                }
            >
                Sign In
            </Button>
        )
    }

    const handleSignOut = async () => {
        await authClient.signOut()
        await queryClient.resetQueries({ queryKey: ["session"] })
        await queryClient.resetQueries({ queryKey: ["token"] })
        router.navigate({ to: "/" })
        const keys = Object.keys(localStorage)
        for (const key of keys) {
            if (key.includes("_CACHE")) {
                localStorage.removeItem(key)
            }
        }
    }

    const getInitials = (name: string) => {
        return name
            .split(" ")
            .map((n) => n[0])
            .join("")
            .toUpperCase()
            .slice(0, 2)
    }

    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <button type="button" className="relative h-8 w-8 rounded-md">
                        <Avatar className="h-8 w-8 rounded-md">
                            <AvatarImage
                                src={session.user.image || undefined}
                                alt={session.user.name || "User"}
                            />
                            <AvatarFallback>
                                {session.user.name ? (
                                    getInitials(session.user.name)
                                ) : (
                                    <UserIcon className="h-4 w-4 rounded-md" />
                                )}
                            </AvatarFallback>
                        </Avatar>
                    </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                    className="w-56"
                    align="end"
                    sideOffset={HEADER_POPOVER_SIDE_OFFSET}
                    forceMount
                >
                    {/* The identity row is a command, not a caption: it opens the profile. */}
                    <DropdownMenuItem asChild>
                        <Link to="/settings/profile">
                            <UserIcon className="h-4 w-4" />
                            <span className="truncate">
                                {getProfileLabel(
                                    session.user.name,
                                    Boolean(session.session.impersonatedBy)
                                )}
                            </span>
                        </Link>
                    </DropdownMenuItem>
                    {/* The way out of someone else's account sits right under their name. */}
                    {session.session.impersonatedBy && (
                        <DropdownMenuItem
                            onClick={() =>
                                void switchImpersonation(session.user.id).catch((error) =>
                                    toast.error(error.message)
                                )
                            }
                        >
                            <ArrowLeft className="h-4 w-4" />
                            <span>Return to My Account</span>
                        </DropdownMenuItem>
                    )}
                    <DropdownMenuItem asChild>
                        <Link to="/settings">
                            <SettingsIcon className="h-4 w-4" />
                            <span>Settings</span>
                        </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                        <Link to="/settings/about">
                            <Info className="h-4 w-4" />
                            <span>About</span>
                        </Link>
                    </DropdownMenuItem>
                    {!session.session.impersonatedBy && currentUser?.canImpersonate && (
                        <DropdownMenuItem onClick={() => setImpersonationOpen(true)}>
                            <UserRoundSearch className="h-4 w-4" />
                            <span>Impersonate User</span>
                        </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onClick={handleSignOut}>
                        <LogOutIcon className="h-4 w-4" />
                        <span>Sign Out</span>
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            {currentUser?.canImpersonate && (
                <ImpersonationPicker
                    open={impersonationOpen}
                    onOpenChange={setImpersonationOpen}
                    currentUserId={session.user.id}
                />
            )}
        </>
    )
}
