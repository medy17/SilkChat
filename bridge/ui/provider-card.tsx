import { CopyStateIcon, CopyStateLabel } from "@/components/copy-state-icon"
import { SecretField } from "@/components/settings/secret-field"
import { SettingsFormActions } from "@/components/settings/settings-section"
import { AnimatedCollapsible } from "@/components/ui/animated-collapsible"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"
import { ChevronDown, FileText, FolderOpen, Pencil, Trash2 } from "lucide-react"
import { type ComponentType, useState } from "react"
import type { BridgeApi, Provider, Report } from "./bridge"

const STATE_CLASSES: Record<Report["state"], string> = {
    off: "bg-muted-foreground/40",
    starting: "bg-amber-500",
    online: "bg-green-500",
    problem: "bg-destructive"
}

// Official builds know SilkChat's own server. Any other build has to be given an address.
const HAS_RETURN_ADDRESS: boolean = import.meta.env.HAS_RETURN_ADDRESS

const isConfigFile = (tunnel: string) => /\.ya?ml$/i.test(tunnel)

// Cloudflare shows the token at the end of an install command, so the whole command works too.
const readToken = (text: string) => text.match(/eyJ[\w+/=-]{40,}/)?.[0] ?? text.trim()

// Same card as a provider in SilkChat's settings: a quiet row, with the fields one step away.
export function ProviderCard({
    id,
    name,
    icon: Icon,
    config,
    report,
    api,
    onSave
}: {
    id: "ollama" | "comfyui"
    name: string
    icon: ComponentType<{ className?: string }>
    config: Provider
    report: Report
    api: BridgeApi
    // Rejects with the reason when Bridge can't use the settings.
    onSave: (config: Provider) => Promise<void>
}) {
    const [draft, setDraft] = useState<Provider | null>(null)
    const [isReplacingToken, setIsReplacingToken] = useState(false)
    const [showsMore, setShowsMore] = useState(false)
    const [pending, setPending] = useState(false)
    const [copied, setCopied] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const isComfyUI = id === "comfyui"
    const isSetUp = config.enabled || config.tunnel !== ""
    const update = (patch: Partial<Provider>) => setDraft((prev) => prev && { ...prev, ...patch })

    const openEditor = () => {
        setDraft({ ...config, enabled: true })
        setIsReplacingToken(false)
        setShowsMore(isComfyUI && !HAS_RETURN_ADDRESS && !config.webhookOrigin)
        setError(null)
    }

    const save = async (next: Provider) => {
        setPending(true)
        setError(null)
        try {
            await onSave(next)
            setDraft(null)
        } catch (caught) {
            setError(String(caught))
        } finally {
            setPending(false)
        }
    }

    const handleToggle = (checked: boolean) => {
        if (checked && !isSetUp) return openEditor()
        // Switching off mid-setup only drops the edits.
        if (!checked && !config.enabled) return setDraft(null)
        void save({ ...config, enabled: checked })
    }

    const handleSaveEditor = () => {
        if (!draft) return
        // An emptied replacement keeps the saved token.
        const keepsToken = isReplacingToken && !draft.tunnel
        void save({ ...draft, tunnel: keepsToken ? config.tunnel : draft.tunnel })
    }

    const handleCopyKey = async () => {
        try {
            await navigator.clipboard.writeText(await api.key(name))
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
        } catch {
            setError("Couldn't copy the key")
        }
    }

    const handleBrowse = async () => {
        const path = await api.browse().catch(() => null)
        if (path) update({ tunnel: path })
    }

    return (
        <Card className="gap-4 p-4 shadow-xs">
            <div className="flex items-center gap-3">
                <div className="flex size-8 shrink-0 items-center justify-center">
                    <Icon className="size-5" />
                </div>
                <div className="min-w-0 flex-1">
                    <h2 className="font-semibold text-sm">{name}</h2>
                    <p
                        role="status"
                        className="mt-0.5 flex items-start gap-2 text-muted-foreground text-xs"
                    >
                        <span
                            className={cn(
                                "mt-1 size-2 shrink-0 rounded-full",
                                STATE_CLASSES[report.state]
                            )}
                        />
                        {report.message}
                    </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                    {config.enabled && !draft && (
                        <Button variant="ghost" size="sm" onClick={() => void handleCopyKey()}>
                            <CopyStateIcon copied={copied} />
                            <CopyStateLabel copied={copied} label="Copy Key" />
                        </Button>
                    )}
                    {isSetUp && !draft && (
                        <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Edit ${name}`}
                            onClick={openEditor}
                        >
                            <Pencil className="size-4" />
                        </Button>
                    )}
                    <Switch
                        checked={config.enabled || draft !== null}
                        onCheckedChange={handleToggle}
                        disabled={pending}
                        aria-label={`Use ${name}`}
                        className="ml-2"
                    />
                </div>
            </div>

            {draft && (
                <div className="space-y-4">
                    {isConfigFile(draft.tunnel) ? (
                        <div className="flex items-center justify-between gap-3 rounded-lg bg-muted/50 p-3">
                            <div className="flex min-w-0 items-center gap-2">
                                <FileText className="size-4 shrink-0 text-green-600" />
                                <span className="truncate text-sm">
                                    {draft.tunnel.split(/[\\/]/).at(-1)}
                                </span>
                            </div>
                            <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                    setIsReplacingToken(false)
                                    update({ tunnel: "" })
                                }}
                            >
                                <Trash2 className="size-4" />
                                Remove
                            </Button>
                        </div>
                    ) : (
                        <SecretField
                            id={`${id}-tunnel`}
                            label="Tunnel Token"
                            hasExistingKey={draft.tunnel !== "" && draft.tunnel === config.tunnel}
                            replacing={isReplacingToken}
                            onReplace={() => {
                                setIsReplacingToken(true)
                                update({ tunnel: "" })
                            }}
                            onRemove={() => update({ tunnel: "" })}
                            value={draft.tunnel}
                            onChange={(text) => update({ tunnel: readToken(text) })}
                            placeholder={
                                isReplacingToken
                                    ? "Leave empty to keep the saved token"
                                    : "Paste the install command from Cloudflare"
                            }
                        />
                    )}
                    <div>
                        <Button
                            variant="ghost"
                            size="sm"
                            aria-expanded={showsMore}
                            onClick={() => setShowsMore((prev) => !prev)}
                            className="px-0 text-muted-foreground hover:bg-transparent hover:text-foreground has-[>svg]:px-0 dark:hover:bg-transparent"
                        >
                            More Options
                            <ChevronDown
                                className={cn("transition-transform", showsMore && "rotate-180")}
                            />
                        </Button>
                        <AnimatedCollapsible open={showsMore} contentClassName="-mx-1 px-1 pb-1">
                            <div inert={!showsMore} className="space-y-4 pt-3">
                                <div className="space-y-2">
                                    <Label htmlFor={`${id}-port`}>{name} Port</Label>
                                    <Input
                                        id={`${id}-port`}
                                        inputMode="numeric"
                                        value={draft.port || ""}
                                        onChange={(event) =>
                                            update({
                                                port: Math.min(
                                                    65535,
                                                    Number(event.target.value.replace(/\D/g, ""))
                                                )
                                            })
                                        }
                                        className="font-mono"
                                    />
                                </div>
                                {isComfyUI && (
                                    <div className="space-y-2">
                                        <Label htmlFor="return-address">Return Address</Label>
                                        <Input
                                            id="return-address"
                                            value={draft.webhookOrigin}
                                            onChange={(event) =>
                                                update({ webhookOrigin: event.target.value })
                                            }
                                            placeholder={
                                                HAS_RETURN_ADDRESS
                                                    ? "SilkChat's own server"
                                                    : "https://"
                                            }
                                            spellCheck={false}
                                            className="font-mono"
                                        />
                                        <p className="text-muted-foreground text-xs">
                                            {HAS_RETURN_ADDRESS
                                                ? "Only change this if you run your own SilkChat."
                                                : "Copy it from the ComfyUI Guide in SilkChat."}
                                        </p>
                                    </div>
                                )}
                                <div className="flex items-center justify-between gap-3">
                                    <p className="text-muted-foreground text-xs">
                                        Already have a cloudflared config file?
                                    </p>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={() => void handleBrowse()}
                                    >
                                        <FolderOpen />
                                        Choose File
                                    </Button>
                                </div>
                            </div>
                        </AnimatedCollapsible>
                    </div>
                </div>
            )}

            {error && (
                <p role="alert" className="text-destructive text-xs">
                    {error}
                </p>
            )}

            {draft && (
                <SettingsFormActions
                    isSaving={pending}
                    saveLabel={config.enabled ? undefined : "Turn On"}
                    onSave={handleSaveEditor}
                    onCancel={() => {
                        setDraft(null)
                        setError(null)
                    }}
                />
            )}
        </Card>
    )
}
