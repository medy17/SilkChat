import { ComfyUIIcon, OllamaIcon } from "@/components/brand-icons"
import { LicenseList, SilkChatLicense } from "@/components/legal/license-list"
import { Logo } from "@/components/logo"
import { SectionNavRow, SectionSwitcher, SectionView } from "@/components/settings/settings-section"
import { Card } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Scale } from "lucide-react"
import { useEffect, useState } from "react"
import type { BridgeApi, Report, Settings } from "./bridge"
import { COMPUTER, TRAY } from "./platform"
import { ProviderCard } from "./provider-card"

const PROVIDERS = [
    { id: "ollama", name: "Ollama", icon: OllamaIcon },
    { id: "comfyui", name: "ComfyUI", icon: ComfyUIIcon }
] as const

const STATUS_INTERVAL_MS = 1500

export function App({ api, initialSettings }: { api: BridgeApi; initialSettings: Settings }) {
    const [settings, setSettings] = useState(initialSettings)
    const [reports, setReports] = useState<[Report, Report] | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [showsLicenses, setShowsLicenses] = useState(false)

    useEffect(() => {
        const refresh = () => void api.status().then(setReports, () => {})
        refresh()
        const timer = setInterval(refresh, STATUS_INTERVAL_MS)
        return () => clearInterval(timer)
    }, [api])

    const save = async (next: Settings) => {
        await api.save(next)
        // Bridge tidies what it was given, such as a pasted address.
        setSettings(await api.load())
    }

    const handleStartupChange = async (startup: boolean) => {
        setError(null)
        try {
            await save({ ...settings, startup })
        } catch (caught) {
            setError(String(caught))
        }
    }

    return (
        <main className="mx-auto max-w-xl space-y-3 px-2.5 py-5">
            <header className="flex items-center gap-3 pb-2">
                <Logo className="size-8 shrink-0" />
                <div>
                    <h1 className="font-semibold text-lg leading-6 tracking-tight">
                        SilkChat Bridge
                    </h1>
                    <p className="text-muted-foreground text-sm">
                        Use the models on this {COMPUTER} in SilkChat.
                    </p>
                </div>
            </header>

            <SectionSwitcher view={showsLicenses ? "licenses" : "providers"}>
                {showsLicenses ? (
                    <SectionView
                        title="Open Source Licenses"
                        description={<SilkChatLicense />}
                        backLabel="Back"
                        onBack={() => setShowsLicenses(false)}
                    >
                        <LicenseList />
                    </SectionView>
                ) : (
                    <div className="space-y-3">
                        {PROVIDERS.map((provider, index) => (
                            <ProviderCard
                                key={provider.id}
                                {...provider}
                                config={settings[provider.id]}
                                report={
                                    reports?.[index] ?? { state: "off", message: "Checking..." }
                                }
                                api={api}
                                onSave={(config) => save({ ...settings, [provider.id]: config })}
                                onConnect={async (config) => {
                                    await api.connect(provider.name, config)
                                    setSettings(await api.load())
                                }}
                            />
                        ))}

                        <Card className="flex-row items-center justify-between gap-3 p-4 shadow-xs">
                            <div>
                                <Label htmlFor="startup">Start at Sign-In</Label>
                                <p className="mt-1 text-muted-foreground text-xs">
                                    Bridge keeps running in the {TRAY} after you close this window.
                                </p>
                            </div>
                            <Switch
                                id="startup"
                                checked={settings.startup}
                                onCheckedChange={(checked) => void handleStartupChange(checked)}
                            />
                        </Card>
                        {error && (
                            <p role="alert" className="text-destructive text-xs">
                                {error}
                            </p>
                        )}
                        <Card className="gap-0 overflow-hidden py-0 shadow-xs">
                            <ul>
                                <SectionNavRow
                                    icon={Scale}
                                    title="Open Source Licenses"
                                    meta="The people and projects Bridge is built with"
                                    onOpen={() => setShowsLicenses(true)}
                                />
                            </ul>
                        </Card>
                    </div>
                )}
            </SectionSwitcher>
        </main>
    )
}
