import {
    type ModelComparison,
    ModelComparisonContent
} from "@/components/settings/model-comparison"
import { SettingsLayout } from "@/components/settings/settings-layout"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { ModelsSettingsContent, type ModelSettingsSection, isModelSettingsSection } from "./models"
import { ProvidersSettingsContent } from "./providers"

type AISetupTab = "providers" | "models" | "compare"

type AISetupSearch = {
    tab: AISetupTab
    section?: ModelSettingsSection
    model?: string
} & ModelComparison

export const Route = createFileRoute("/settings/ai-setup")({
    validateSearch: (search: Record<string, unknown>): AISetupSearch => {
        // The compared models only belong to the Compare tab.
        if (search.tab === "compare") {
            return {
                tab: "compare",
                a: typeof search.a === "string" ? search.a : undefined,
                b: typeof search.b === "string" ? search.b : undefined
            }
        }
        const tab: AISetupTab = search.tab === "models" ? "models" : "providers"
        // Sections only belong to the Models tab, and an open model to its Built-In list.
        if (tab !== "models" || !isModelSettingsSection(search.section)) return { tab }
        return search.section === "built-in" && typeof search.model === "string"
            ? { tab, section: search.section, model: search.model }
            : { tab, section: search.section }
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
                    <TabsList className="grid w-full grid-cols-3 sm:mx-auto sm:min-w-[28rem] sm:max-w-[36rem]">
                        <TabsTrigger value="providers" className="text-center">
                            Providers
                        </TabsTrigger>
                        <TabsTrigger value="models" className="text-center">
                            Models
                        </TabsTrigger>
                        <TabsTrigger value="compare" className="text-center">
                            Compare
                        </TabsTrigger>
                    </TabsList>
                </div>

                <TabsContent value="providers">
                    <ProvidersSettingsContent />
                </TabsContent>

                <TabsContent value="models">
                    <ModelsSettingsContent
                        section={search.section}
                        modelId={search.model}
                        // Pushed like moderation's open account, so the browser's Back
                        // returns to the overview.
                        onSectionChange={(section) =>
                            navigate({ search: { tab: "models", section } })
                        }
                    />
                </TabsContent>

                <TabsContent value="compare">
                    <ModelComparisonContent
                        comparison={search}
                        onChange={({ a, b }) =>
                            navigate({ search: { tab: "compare", a, b }, replace: true })
                        }
                    />
                </TabsContent>
            </Tabs>
        </SettingsLayout>
    )
}
