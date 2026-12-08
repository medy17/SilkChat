import { LegalPage } from "@/components/legal/legal-page"
import { PrivacyPolicy } from "@/components/legal/privacy-policy"
import { createLazyFileRoute } from "@tanstack/react-router"

export const Route = createLazyFileRoute("/privacy-policy")({
    component: () => (
        <LegalPage title="SilkChat Privacy Policy">
            <PrivacyPolicy />
        </LegalPage>
    )
})
