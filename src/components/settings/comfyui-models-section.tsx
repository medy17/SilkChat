import { EmptyStateArtwork } from "@/components/empty-state-artwork"
import { ComfyUIModelForm } from "@/components/settings/comfyui-model-form"
import { EditModelButtons, ModelRow } from "@/components/settings/model-row"
import { SectionView, StatusDot } from "@/components/settings/settings-section"
import { Button } from "@/components/ui/button"
import { api } from "@/convex/_generated/api"
import { type ComfyModel, createComfyModelId, getComfyErrorMessage } from "@/lib/comfyui"
import { useMutation } from "convex/react"
import { Plus } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

/** The ComfyUI workflows someone added as image models, in AI Setup's Models tab. */
export function ComfyUIModelsSection({
    models,
    isConnected,
    onBack
}: {
    models: ComfyModel[]
    isConnected: boolean
    onBack: () => void
}) {
    const saveModel = useMutation(api.comfyui.saveModel)
    const removeModel = useMutation(api.comfyui.removeModel)
    const [isAdding, setIsAdding] = useState(false)
    const [editingId, setEditingId] = useState<string | null>(null)

    // Rethrows so the form keeps its edits open.
    const handleSave = async (model: ComfyModel, verb: string) => {
        try {
            await saveModel({ model })
            toast.success(`${model.name} ${verb}`)
        } catch (error) {
            toast.error(getComfyErrorMessage(error, `Failed to save ${model.name}`))
            throw error
        }
    }
    const handleRemove = async (model: ComfyModel) => {
        try {
            await removeModel({ id: model.id })
            toast.success(`${model.name} deleted`)
        } catch (error) {
            toast.error(getComfyErrorMessage(error, `Failed to delete ${model.name}`))
        }
    }

    return (
        <SectionView
            title="ComfyUI"
            description={isConnected ? undefined : "ComfyUI is off. Turn it on in Providers."}
            action={
                isConnected && !isAdding ? (
                    <Button
                        size="sm"
                        onClick={() => {
                            setEditingId(null)
                            setIsAdding(true)
                        }}
                    >
                        <Plus className="size-4" />
                        Add Model
                    </Button>
                ) : null
            }
            backLabel="Models"
            onBack={onBack}
        >
            {models.length === 0 && !isAdding && (
                <div className="rounded-lg border px-6 py-8 text-center">
                    <EmptyStateArtwork scene="no-models" />
                    <p className="mt-4 font-medium">No models yet</p>
                    <p className="mt-1 text-muted-foreground text-sm">
                        Add a workflow from your server to use it in SilkScreen.
                    </p>
                </div>
            )}

            {isAdding && (
                <ComfyUIModelForm
                    idPrefix="new-comfyui-model"
                    saveLabel="Add Model"
                    onSave={async (data) => {
                        await handleSave({ ...data, id: createComfyModelId() }, "added")
                        setIsAdding(false)
                    }}
                    onCancel={() => setIsAdding(false)}
                />
            )}

            {models.map((model) =>
                editingId === model.id ? (
                    <ComfyUIModelForm
                        key={model.id}
                        idPrefix={model.id}
                        initial={model}
                        onSave={async (data) => {
                            await handleSave({ ...data, id: model.id }, "updated")
                            setEditingId(null)
                        }}
                        onCancel={() => setEditingId(null)}
                    />
                ) : (
                    <ModelRow
                        key={model.id}
                        name={model.name}
                        abilities={[]}
                        imageGeneration
                        dimmed={!model.enabled || !isConnected}
                        meta={
                            model.enabled ? undefined : <StatusDot active={false} label="Hidden" />
                        }
                        actions={
                            <EditModelButtons
                                name={model.name}
                                onEdit={() => {
                                    setIsAdding(false)
                                    setEditingId(model.id)
                                }}
                                onDelete={() => void handleRemove(model)}
                            />
                        }
                    />
                )
            )}
        </SectionView>
    )
}
