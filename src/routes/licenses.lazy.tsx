import { LegalPage } from "@/components/legal/legal-page"
import { LicenseList, SilkChatLicense } from "@/components/legal/license-list"
import { createLazyFileRoute } from "@tanstack/react-router"

export const Route = createLazyFileRoute("/licenses")({
    component: () => (
        <LegalPage title="Open Source Licenses">
            <div className="mb-8 space-y-4 text-muted-foreground">
                <SilkChatLicense />
                <p>It is built with the work of the people and projects below.</p>
            </div>
            <LicenseList />
        </LegalPage>
    )
})
