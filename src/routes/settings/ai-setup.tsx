import { SettingsLayout } from "@/components/settings/settings-layout"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { ModelsSettingsContent, type ModelSettingsSection, isModelSettingsSection } from "./models"
import { ProvidersSettingsContent } from "./providers"

type AISetupTab = "providers" | "models"

type AISetupSearch = { tab: AISetupTab; section?: ModelSettingsSection }

export const Route = createFileRoute("/settings/ai-setup")({
    validateSearch: (search: Record<string, unknown>): AISetupSearch => {
        const tab: AISetupTab =
            search.tab === "models" || search.tab === "providers" ? search.tab : "providers"
        // Sections only belong to the Models tab.
        return tab === "models" && isModelSettingsSection(search.section)
            ? { tab, section: search.section }
            : { tab }
    },
    component: AISetupSettingsRoute
})

function AISetupSettingsRoute() {
    const navigate = useNavigate({ from: "/settings/ai-setup" })
    const search = Route.useSearch()

    return (
        <SettingsLayout title="AI Setup" description="Configure AI providers and available models.">
            <Tabs
                value={search.tab}
                onValueChange={(value) =>
                    navigate({
                        search: { tab: value as AISetupTab },
                        replace: true
                    })
                }
                className="space-y-6"
            >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <TabsList className="grid w-full grid-cols-2 sm:mx-auto sm:min-w-[28rem] sm:max-w-[36rem]">
                        <TabsTrigger value="providers" className="text-center">
                            Providers
                        </TabsTrigger>
                        <TabsTrigger value="models" className="text-center">
                            Models
                        </TabsTrigger>
                    </TabsList>
                </div>

                <TabsContent value="providers">
                    <ProvidersSettingsContent />
                </TabsContent>

                <TabsContent value="models">
                    <ModelsSettingsContent
                        section={search.section}
                        // Pushed like moderation's open account, so the browser's Back
                        // returns to the overview.
                        onSectionChange={(section) =>
                            navigate({ search: { tab: "models", section } })
                        }
                    />
                </TabsContent>
            </Tabs>
        </SettingsLayout>
    )
}
