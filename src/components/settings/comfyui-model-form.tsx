import { ComfyUIIcon } from "@/components/brand-icons"
import { ErrorHeading } from "@/components/error-heading"
import { SPOTLIGHT_CARD_CLASS } from "@/components/renderers/spotlight-frame"
import {
    CatalogModelPicker,
    InlineTextField,
    MODEL_FORM_CARD_CLASS
} from "@/components/settings/custom-model-form/fields"
import { SettingsFormActions } from "@/components/settings/settings-section"
import { AnimatedCollapsible } from "@/components/ui/animated-collapsible"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { api } from "@/convex/_generated/api"
import type { ImageResolution } from "@/convex/lib/models"
import type { ComfyWorkflowSummary } from "@/convex/lib/comfyui_proxy"
import { type ComfyModelFormData, getComfyErrorMessage, suggestComfyModelName } from "@/lib/comfyui"
import { IMAGE_RESOLUTION_OPTIONS } from "@/lib/image-generation-defaults"
import { cn } from "@/lib/utils"
import { useAction } from "convex/react"
import { Unplug } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"

const EMPTY_MODEL: ComfyModelFormData = {
    name: "",
    workflowId: "",
    maxResolution: "1K",
    maxReferenceImages: 0,
    enabled: true
}

// The workflows on the user's server. Opening the picker loads them again, for one that was just
// saved in ComfyUI or a server that was just turned on.
function useComfyWorkflows() {
    const listWorkflows = useAction(api.comfyui.listWorkflows)
    const [workflows, setWorkflows] = useState<ComfyWorkflowSummary[]>()
    const [error, setError] = useState<string | null>(null)
    const isLoading = useRef(false)

    const reload = useCallback(async () => {
        if (isLoading.current) return
        isLoading.current = true
        try {
            setWorkflows(await listWorkflows({}))
            setError(null)
        } catch (caught) {
            setError(getComfyErrorMessage(caught, "Couldn't load workflows from your server"))
        } finally {
            isLoading.current = false
        }
    }, [listWorkflows])

    useEffect(() => void reload(), [reload])

    return { workflows, error, reload }
}

// Laid out like the form for other custom models. What gets added is one of the server's
// workflows, under a name the user picks.
export function ComfyUIModelForm({
    idPrefix,
    initial = EMPTY_MODEL,
    saveLabel,
    onSave,
    onCancel
}: {
    idPrefix: string
    initial?: ComfyModelFormData
    saveLabel?: string
    onSave: (data: ComfyModelFormData) => Promise<void>
    onCancel: () => void
}) {
    const [form, setForm] = useState<ComfyModelFormData>({
        name: initial.name,
        workflowId: initial.workflowId,
        maxResolution: initial.maxResolution,
        maxReferenceImages: initial.maxReferenceImages,
        enabled: initial.enabled
    })
    const [isSaving, setIsSaving] = useState(false)
    const { workflows, error, reload } = useComfyWorkflows()
    const update = (patch: Partial<ComfyModelFormData>) =>
        setForm((prev) => ({ ...prev, ...patch }))

    const catalog = {
        entries: workflows?.map(({ id, problem }) => ({
            id,
            problem,
            name: suggestComfyModelName(id)
        })),
        placeholder: "Choose a workflow on your server",
        select: (workflowId: string) =>
            setForm((prev) => ({
                ...prev,
                workflowId,
                maxReferenceImages:
                    workflows?.find(({ id }) => id === workflowId)?.maxReferenceImages ?? 0,
                // A name the user typed stays; one that came from the last workflow is replaced.
                name:
                    !prev.name.trim() || prev.name === suggestComfyModelName(prev.workflowId)
                        ? suggestComfyModelName(workflowId)
                        : prev.name
            }))
    }
    const pickerProps = {
        id: `${idPrefix}-workflow`,
        value: form.workflowId,
        catalog,
        searchPlaceholder: "Workflow name",
        loadingMessage: error ?? "Loading workflows...",
        emptyMessage:
            workflows?.length === 0
                ? "Save a workflow in ComfyUI to see it here"
                : "No workflows found",
        onOpen: () => void reload()
    }

    const save = async () => {
        setIsSaving(true)
        try {
            await onSave({ ...form, name: form.name.trim() })
        } catch {
            // The parent reports the error, and the form keeps its edits.
        } finally {
            setIsSaving(false)
        }
    }

    return (
        <div className={MODEL_FORM_CARD_CLASS}>
            <div className="flex items-center gap-4">
                <div className="flex w-12 shrink-0 items-center justify-center">
                    <ComfyUIIcon className="size-12" />
                </div>
                {form.workflowId ? (
                    <>
                        <div className="min-w-0 flex-1">
                            <InlineTextField
                                id={`${idPrefix}-name`}
                                label="Name"
                                value={form.name}
                                onChange={(name) => update({ name })}
                                placeholder="Krea 2 Turbo"
                                className="font-semibold text-lg"
                            />
                            <CatalogModelPicker
                                {...pickerProps}
                                variant="ghost"
                                aria-label="Change Workflow"
                                className="-mx-2 h-7 w-auto max-w-[calc(100%+1rem)] justify-start gap-1 px-2 text-muted-foreground has-[>svg]:px-2"
                            />
                        </div>
                        <div className="flex shrink-0 items-center gap-2 self-start pt-1">
                            <span aria-hidden="true" className="text-muted-foreground text-xs">
                                {form.enabled ? "Visible" : "Hidden"}
                            </span>
                            <Switch
                                checked={form.enabled}
                                onCheckedChange={(enabled) => update({ enabled })}
                                aria-label="Show in SilkScreen"
                            />
                        </div>
                    </>
                ) : (
                    <h3 className="font-semibold text-lg">New Model</h3>
                )}
            </div>

            {form.workflowId ? (
                <section>
                    <h4 className="font-semibold text-base">Max Resolution</h4>
                    <p className="mt-1 text-muted-foreground text-sm">
                        When you pick a higher resolution in SilkScreen, this model uses its max
                        instead.
                    </p>
                    <Tabs
                        value={form.maxResolution}
                        onValueChange={(value) =>
                            update({ maxResolution: value as ImageResolution })
                        }
                        className="mt-3"
                    >
                        <TabsList aria-label="Max Resolution" className="w-full sm:w-64">
                            {IMAGE_RESOLUTION_OPTIONS.map((resolution) => (
                                <TabsTrigger key={resolution} value={resolution}>
                                    {resolution}
                                </TabsTrigger>
                            ))}
                        </TabsList>
                    </Tabs>
                </section>
            ) : (
                <div className="space-y-2">
                    <Label htmlFor={pickerProps.id}>Workflow</Label>
                    <CatalogModelPicker {...pickerProps} />
                </div>
            )}

            {/* Without a list there's nothing to pick from, so it says why. */}
            <AnimatedCollapsible open={Boolean(error)}>
                {error && (
                    <div role="alert" className={cn(SPOTLIGHT_CARD_CLASS, "p-4")}>
                        <ErrorHeading icon={Unplug} title={error} />
                    </div>
                )}
            </AnimatedCollapsible>

            <SettingsFormActions
                isSaving={isSaving}
                canSave={Boolean(form.workflowId && form.name.trim())}
                saveLabel={saveLabel}
                onSave={() => void save()}
                onCancel={onCancel}
            />
        </div>
    )
}
