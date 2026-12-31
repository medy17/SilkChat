"use client"

import { AppNoticeProvider } from "@/components/notices/app-notice-provider"
import { useOnboarding } from "@/hooks/use-onboarding"
import { useEffect, useState } from "react"
import { DEV_OPEN_ONBOARDING_EVENT } from "./dev-onboarding"
import { OnboardingDialog } from "./onboarding-dialog"

export function OnboardingProvider({ children }: { children: React.ReactNode }) {
    const { shouldShowOnboarding, isLoading, completeOnboarding } = useOnboarding()
    const [open, setOpen] = useState(false)

    useEffect(() => {
        if (isLoading || !shouldShowOnboarding) {
            setOpen(false)
            return
        }
        const timer = setTimeout(() => setOpen(true), 1000)
        return () => clearTimeout(timer)
    }, [isLoading, shouldShowOnboarding])

    useEffect(() => {
        if (!import.meta.env.DEV) return
        const preview = () => setOpen(true)
        document.addEventListener(DEV_OPEN_ONBOARDING_EVENT, preview)
        const params = new URLSearchParams(window.location.search)
        if (params.get("onboarding") === "1" || params.has("showOnboarding")) preview()
        return () => document.removeEventListener(DEV_OPEN_ONBOARDING_EVENT, preview)
    }, [])

    return (
        <>
            {children}
            <OnboardingDialog
                isOpen={open}
                onComplete={async () => {
                    setOpen(false)
                    await completeOnboarding()
                }}
            />
            <AppNoticeProvider paused={isLoading || !!shouldShowOnboarding || open} />
        </>
    )
}
