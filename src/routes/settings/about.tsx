import { AboutContent } from "@/components/about-content"
import { LicenseList, SilkChatLicense } from "@/components/legal/license-list"
import { PRIVACY_EFFECTIVE_DATE, PrivacyPolicy } from "@/components/legal/privacy-policy"
import { TERMS_EFFECTIVE_DATE, TermsOfService } from "@/components/legal/terms-of-service"
import { SettingsLayout } from "@/components/settings/settings-layout"
import { SectionNavRow, SectionSwitcher, SectionView } from "@/components/settings/settings-section"
import { Card } from "@/components/ui/card"
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { Info, Scale, ScrollText, Shield } from "lucide-react"
import type { ReactNode } from "react"

const ABOUT_SECTIONS = ["silkchat", "terms", "privacy", "licenses"] as const

type AboutSection = (typeof ABOUT_SECTIONS)[number]

const isAboutSection = (value: unknown): value is AboutSection =>
    ABOUT_SECTIONS.includes(value as AboutSection)

export const Route = createFileRoute("/settings/about")({
    validateSearch: (search: Record<string, unknown>): { section?: AboutSection } =>
        isAboutSection(search.section) ? { section: search.section } : {},
    component: AboutSettingsRoute
})

function AboutSettingsRoute() {
    const navigate = useNavigate({ from: "/settings/about" })
    const { section } = Route.useSearch()
    // Pushed, so the browser's Back returns to the overview.
    const openSection = (next: AboutSection) => navigate({ search: { section: next } })
    const viewProps = { backLabel: "About", onBack: () => navigate({ search: {} }) }

    return (
        <SettingsLayout title="About" description="SilkChat, its policies, and its licenses.">
            <SectionSwitcher view={section ?? "overview"}>
                {section === "silkchat" ? (
                    <SectionView
                        title="About SilkChat"
                        description="One workspace for every AI model."
                        {...viewProps}
                    >
                        <div className="pt-3">
                            <AboutContent compact />
                        </div>
                    </SectionView>
                ) : section === "terms" ? (
                    <SectionView title="Terms of Service" {...viewProps}>
                        <LegalText>
                            <TermsOfService />
                        </LegalText>
                    </SectionView>
                ) : section === "privacy" ? (
                    <SectionView title="Privacy Policy" {...viewProps}>
                        <LegalText>
                            <PrivacyPolicy />
                        </LegalText>
                    </SectionView>
                ) : section === "licenses" ? (
                    <SectionView
                        title="Open Source Licenses"
                        description={<SilkChatLicense />}
                        {...viewProps}
                    >
                        <LicenseList />
                    </SectionView>
                ) : (
                    <Card className="gap-0 overflow-hidden py-0 shadow-none">
                        <ul>
                            <SectionNavRow
                                icon={Info}
                                title="About SilkChat"
                                meta="What it is and who makes it"
                                onOpen={() => openSection("silkchat")}
                            />
                            <SectionNavRow
                                icon={ScrollText}
                                title="Terms of Service"
                                meta={`Updated ${TERMS_EFFECTIVE_DATE}`}
                                onOpen={() => openSection("terms")}
                            />
                            <SectionNavRow
                                icon={Shield}
                                title="Privacy Policy"
                                meta={`Updated ${PRIVACY_EFFECTIVE_DATE}`}
                                onOpen={() => openSection("privacy")}
                            />
                            <SectionNavRow
                                icon={Scale}
                                title="Open Source Licenses"
                                meta="The people and projects SilkChat is built with"
                                onOpen={() => openSection("licenses")}
                            />
                        </ul>
                    </Card>
                )}
            </SectionSwitcher>
        </SettingsLayout>
    )
}

// The documents are sized for their own pages, so their headings step down to fit under a
// settings title.
function LegalText({ children }: { children: ReactNode }) {
    return <div className="text-sm [&_h2]:text-base [&_h3]:text-sm">{children}</div>
}
