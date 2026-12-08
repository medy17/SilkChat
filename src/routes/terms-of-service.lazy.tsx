import { LegalPage } from "@/components/legal/legal-page"
import { TermsOfService } from "@/components/legal/terms-of-service"
import { createLazyFileRoute } from "@tanstack/react-router"

export const Route = createLazyFileRoute("/terms-of-service")({
    component: () => (
        <LegalPage title="SilkChat Terms of Service">
            <TermsOfService />
        </LegalPage>
    )
})
