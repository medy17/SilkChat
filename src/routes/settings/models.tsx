import { OllamaIcon, OpenRouterIcon } from "@/components/brand-icons"
import { ModelCostIndicator } from "@/components/model-cost-indicator"
import { ModelExpiryBadge } from "@/components/model-expiry-badge"
import { getProviderIcon } from "@/components/model-picker-icons"
import { CustomModelForm, EMPTY_CUSTOM_MODEL } from "@/components/settings/custom-model-form"
import { ModelDetailView } from "@/components/settings/model-detail-view"
import {
    type ReorderableFavoriteItem,
    ReorderableFavoritesList,
    SettingsFavoriteStarButton
} from "@/components/settings/reorderable-favorites-list"
import {
    SectionNavRow,
    SectionSwitcher,
    SectionView,
    StatusDot
} from "@/components/settings/settings-section"
import { ModelListSkeleton } from "@/components/settings/settings-skeletons"
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { api } from "@/convex/_generated/api"
import { type SharedModel, isChatModel } from "@/convex/lib/models"
import { OLLAMA_PROVIDER_ID } from "@/convex/lib/ollama"
import type { ModelAbility, StoredModelAbility } from "@/convex/schema/settings"
import { useSession } from "@/hooks/auth-hooks"
import { useModelFavorites } from "@/hooks/use-model-favorites"
import { getFavoriteModelIdsByRecentlyAdded } from "@/lib/model-favorites"
import {
    type CustomModelFormData,
    type DisplayModel,
    getAbilityIcon,
    getAbilityLabel,
    getModelRoutingDisabledReason,
    getProviderDisplayName,
    isCustomModelProviderAvailable,
    isImageGenerationCapableModel,
    isSupportedCustomModelCoreProvider,
    useAvailableModels
} from "@/lib/models-providers-shared"
import { useSharedModels } from "@/lib/shared-models"
import { MAX_FAVORITES } from "@/lib/synced-favorites"
import { cn } from "@/lib/utils"
import { useConvexQuery } from "@convex-dev/react-query"
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { useMutation } from "convex/react"
import {
    Boxes,
    ChevronRight,
    CircleOff,
    Image,
    Pencil,
    Plus,
    Puzzle,
    Star,
    Trash2
} from "lucide-react"
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"

export const Route = createFileRoute("/settings/models")({
    component: LegacyModelsRedirect
})

export const MODEL_SETTINGS_SECTIONS = ["favorites", "custom", "built-in", "unavailable"] as const
export type ModelSettingsSection = (typeof MODEL_SETTINGS_SECTIONS)[number]

export const isModelSettingsSection = (value: unknown): value is ModelSettingsSection =>
    MODEL_SETTINGS_SECTIONS.includes(value as ModelSettingsSection)

// How many favorite names the overview row spells out before summarizing the rest.
const FAVORITE_PREVIEW_NAMES = 3

// Stored custom models may still carry the legacy "pdf" ability.
const normalizeAbilities = (abilities: readonly (StoredModelAbility | ModelAbility)[]) => [
    ...new Set(
        abilities
            .map((ability) => (ability === "pdf" ? "native_pdf" : ability))
            .filter((ability) => ability !== "effort_control")
    )
]

const isCustomDisplayModel = (model: DisplayModel) => "isCustom" in model && model.isCustom

function LegacyModelsRedirect() {
    const navigate = useNavigate()

    useEffect(() => {
        navigate({
            to: "/settings/ai-setup",
            search: { tab: "models" },
            replace: true
        })
    }, [navigate])

    return null
}

function ModelRow({
    name,
    badges,
    abilities,
    imageGeneration = false,
    meta,
    actions,
    dimmed = false,
    openModelId
}: {
    name: string
    badges?: ReactNode
    abilities: ModelAbility[]
    imageGeneration?: boolean
    meta?: ReactNode
    actions?: ReactNode
    dimmed?: boolean
    // Makes the whole row open this built-in model's page.
    openModelId?: string
}) {
    return (
        <Card
            className={cn(
                "gap-0 px-4 py-3 shadow-xs",
                dimmed && "bg-muted/20 opacity-60",
                openModelId &&
                    "relative transition-colors hover:bg-muted/40 has-[a:focus-visible]:bg-muted/40"
            )}
        >
            <div
                className={cn(
                    "flex justify-between gap-2",
                    openModelId
                        ? "items-center"
                        : "flex-col items-start sm:flex-row sm:items-center"
                )}
            >
                <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <h4 className="font-semibold text-sm">
                            {openModelId ? (
                                <Link
                                    to="/settings/ai-setup"
                                    search={{
                                        tab: "models",
                                        section: "built-in",
                                        model: openModelId
                                    }}
                                    className="outline-none after:absolute after:inset-0"
                                >
                                    {name}
                                </Link>
                            ) : (
                                name
                            )}
                        </h4>
                        {badges}
                    </div>
                    {(imageGeneration || abilities.length > 0) && (
                        <div className="mt-1 flex flex-wrap gap-0.75">
                            {imageGeneration && (
                                <Badge variant="secondary" className="gap-1.5 px-1.5 text-xs">
                                    <Image className="size-3" />
                                    Image Generation
                                </Badge>
                            )}
                            {abilities.map((ability) => {
                                const Icon = getAbilityIcon(ability)
                                return (
                                    <Badge
                                        key={ability}
                                        variant="secondary"
                                        className="gap-1.5 px-1.5 text-xs"
                                    >
                                        <Icon className="size-3" />
                                        {getAbilityLabel(ability)}
                                    </Badge>
                                )
                            })}
                        </div>
                    )}
                </div>
                {(meta || actions || openModelId) && (
                    <div className="flex shrink-0 items-center gap-1">
                        {meta && <span className="mr-2">{meta}</span>}
                        {openModelId ? <div className="relative z-10">{actions}</div> : actions}
                        {openModelId && <ChevronRight className="size-4 text-muted-foreground" />}
                    </div>
                )}
            </div>
        </Card>
    )
}

function SharedModelRow({
    model,
    meta,
    actions,
    dimmed = false,
    openModelId
}: {
    model: DisplayModel
    meta?: ReactNode
    actions?: ReactNode
    dimmed?: boolean
    openModelId?: string
}) {
    return (
        <ModelRow
            name={model.name}
            abilities={normalizeAbilities(model.abilities)}
            imageGeneration={isImageGenerationCapableModel(model)}
            meta={meta}
            actions={actions}
            dimmed={dimmed}
            openModelId={openModelId}
        />
    )
}

// Leaving a model's page returns to its row instead of the top of a long list.
function BuiltInModelRow({
    model,
    actions,
    wasOpen
}: {
    model: DisplayModel
    actions?: ReactNode
    wasOpen: boolean
}) {
    const rowRef = useRef<HTMLDivElement>(null)

    // biome-ignore lint/correctness/useExhaustiveDependencies: only when the list appears.
    useLayoutEffect(() => {
        if (wasOpen) rowRef.current?.scrollIntoView({ block: "center" })
    }, [])

    return (
        <div ref={rowRef}>
            <SharedModelRow model={model} actions={actions} openModelId={model.id} />
        </div>
    )
}

const countModels = (count: number) => `${count} ${count === 1 ? "model" : "models"}`

export function ModelsSettingsContent({
    section,
    modelId,
    onSectionChange
}: {
    section: ModelSettingsSection | undefined
    // The built-in model whose page is open.
    modelId: string | undefined
    onSectionChange: (section: ModelSettingsSection | undefined) => void
}) {
    const session = useSession()
    const userSettings = useConvexQuery(
        api.settings.getUserSettings,
        session.user?.id ? {} : "skip"
    )
    const updateSettings = useMutation(api.settings.updateUserSettingsPartial)
    // The provider a new model starts on, or null when not adding one.
    const [addingProviderId, setAddingProviderId] = useState<string | null>(null)
    const isAdding = addingProviderId !== null
    const [editingId, setEditingId] = useState<string | null>(null)

    const { availableModels, unavailableModels, pickerModels, currentProviders } =
        useAvailableModels(userSettings)
    const { models: sharedModels, isPending: sharedModelsPending } = useSharedModels()
    const { favoriteModelIds, canAddFavorite, toggleFavorite, reorderFavorites } =
        useModelFavorites(session.user?.id, pickerModels, sharedModels)

    const favoriteModelIdSet = useMemo(() => new Set(favoriteModelIds), [favoriteModelIds])
    const pickerChatModelsById = useMemo(
        () =>
            new Map(
                pickerModels.filter((model) => isChatModel(model)).map((model) => [model.id, model])
            ),
        [pickerModels]
    )
    const favoriteModelItems = useMemo<ReorderableFavoriteItem[]>(
        () =>
            getFavoriteModelIdsByRecentlyAdded(favoriteModelIds).flatMap((modelId) => {
                const model = pickerChatModelsById.get(modelId)
                if (!model) return []
                const isCustom = isCustomDisplayModel(model)
                const dimmed =
                    Boolean(getModelRoutingDisabledReason(model)) ||
                    (isCustom && Boolean(model.unavailableReason))

                return [
                    {
                        id: model.id,
                        label: model.name,
                        dimmed,
                        leading: (
                            <span
                                className="flex size-5 items-center justify-center text-muted-foreground"
                                aria-hidden="true"
                            >
                                {getProviderIcon(model, isCustom)}
                            </span>
                        ),
                        badges: (
                            <>
                                {!isCustom && <ModelCostIndicator model={model as SharedModel} />}
                                {isCustom && (
                                    <Badge
                                        variant="secondary"
                                        className="text-[0.625rem] uppercase tracking-wide"
                                    >
                                        Custom
                                    </Badge>
                                )}
                            </>
                        )
                    }
                ]
            }),
        [favoriteModelIds, pickerChatModelsById]
    )

    // Any section change, the browser's Back included, drops an open add or edit form.
    // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the section changes.
    useLayoutEffect(() => {
        setAddingProviderId(null)
        setEditingId(null)
    }, [section])

    const lastOpenedModelRef = useRef<string>(undefined)
    useEffect(() => {
        if (modelId || section !== "built-in") lastOpenedModelRef.current = modelId
    }, [modelId, section])

    // The favorites list resolves against the catalogue, so it waits for both.
    if (!userSettings || "error" in userSettings || sharedModelsPending) {
        return (
            <ModelListSkeleton
                view={
                    modelId
                        ? "model"
                        : !section
                          ? "overview"
                          : section === "favorites"
                            ? "favorites"
                            : "list"
                }
            />
        )
    }

    const builtInModels = availableModels.filter((model) => !isCustomDisplayModel(model))
    const unavailableBuiltIns = unavailableModels.filter((model) => !isCustomDisplayModel(model))
    // Every stored custom model, including ones switched off, so they can be turned back on.
    // IDs hold the time each model was added and arrive sorted, so reversing puts the newest first.
    const customModels = Object.entries(userSettings.customModels ?? {}).reverse()

    const providerOptions = [
        ...Object.entries(currentProviders.core)
            .filter(([id, provider]) => provider.enabled && isSupportedCustomModelCoreProvider(id))
            .map(([id]) => id),
        ...Object.entries(currentProviders.custom)
            .filter(([, provider]) => provider.enabled)
            .map(([id]) => id)
    ]

    const openRouter = currentProviders.core.openrouter
    const builtInDescription = openRouter?.enabled
        ? (openRouter.usageMode ?? "fallback") === "priority"
            ? "Using your OpenRouter key"
            : "Your OpenRouter key takes over when included usage runs out"
        : undefined

    // Show the unavailable reason once when every model shares it, per row otherwise.
    const getUnavailableReason = (model: DisplayModel) =>
        getModelRoutingDisabledReason(model) ?? "No provider configured"
    const unavailableReasons = new Set(unavailableBuiltIns.map(getUnavailableReason))
    const sharedUnavailableReason =
        unavailableReasons.size === 1 ? [...unavailableReasons][0] : undefined

    const getProviderLabel = (providerId: string) => {
        const isKnown =
            isSupportedCustomModelCoreProvider(providerId) || providerId in currentProviders.custom
        return isKnown ? getProviderDisplayName(providerId, currentProviders) : "Provider removed"
    }

    const saveCustomModel = async (modelId: string, data: CustomModelFormData, verb: string) => {
        try {
            await updateSettings({ customModelUpdates: { [modelId]: data } })
            toast.success(`${data.name} ${verb}`)
        } catch (error) {
            toast.error(`Failed to save ${data.name}`)
            console.error(error)
            throw error
        }
    }

    const handleDeleteCustomModel = async (modelId: string) => {
        try {
            await updateSettings({ customModelUpdates: { [modelId]: null } })
            toast.success("Custom model deleted")
        } catch (error) {
            toast.error("Failed to delete custom model")
            console.error(error)
        }
    }

    const hasOpenRouter = providerOptions.includes("openrouter")
    const hasOllama = providerOptions.includes(OLLAMA_PROVIDER_ID)
    const otherProviderIds = providerOptions.filter(
        (id) => id !== "openrouter" && id !== OLLAMA_PROVIDER_ID
    )
    const startAdding = (providerId: string) => {
        setEditingId(null)
        setAddingProviderId(providerId)
    }

    // OpenRouter gets its own button since most custom models come from its catalog. Several
    // buttons take their own row on phones, with shorter labels so they fit on it.
    const stacksCustomAction = otherProviderIds.length > 0 || hasOllama
    const customAction = isAdding ? null : (
        <div className="flex flex-wrap gap-2 max-sm:*:flex-1 sm:justify-end">
            {otherProviderIds.length > 0 && (
                <Button
                    variant="outline"
                    size="sm"
                    onClick={() => startAdding(otherProviderIds[0] ?? "")}
                >
                    <Plus className="size-4" />
                    Add Model
                </Button>
            )}
            {hasOllama && (
                <Button
                    variant="outline"
                    size="sm"
                    aria-label="Add Ollama Model"
                    onClick={() => startAdding(OLLAMA_PROVIDER_ID)}
                >
                    <OllamaIcon className="size-4" />
                    <span className="sm:hidden">Ollama</span>
                    <span className="max-sm:hidden">Add Ollama Model</span>
                </Button>
            )}
            {hasOpenRouter ? (
                <Button
                    size="sm"
                    aria-label="Add OpenRouter Model"
                    onClick={() => startAdding("openrouter")}
                >
                    <OpenRouterIcon className="size-4" />
                    {stacksCustomAction && <span className="sm:hidden">OpenRouter</span>}
                    <span className={cn(stacksCustomAction && "max-sm:hidden")}>
                        Add OpenRouter Model
                    </span>
                </Button>
            ) : (
                <Button variant="outline" size="sm" asChild>
                    <Link to="/settings/ai-setup" search={{ tab: "providers" }}>
                        <OpenRouterIcon className="size-4" />
                        Set up OpenRouter
                    </Link>
                </Button>
            )}
        </div>
    )

    // Unavailable only exists while something is; a stale link lands on the overview.
    const view = section === "unavailable" && unavailableBuiltIns.length === 0 ? undefined : section
    // A link to a model that's gone lands on the list.
    const openModel = modelId ? builtInModels.find((model) => model.id === modelId) : undefined
    const openSection = onSectionChange
    const toOverview = () => onSectionChange(undefined)

    const favoriteNames = favoriteModelItems.map((item) => item.label)
    const favoritesMeta =
        favoriteNames.length === 0
            ? "Star models to pin them to the top of the model picker"
            : favoriteNames.length > FAVORITE_PREVIEW_NAMES
              ? `${favoriteNames.slice(0, FAVORITE_PREVIEW_NAMES).join(", ")} and ${
                    favoriteNames.length - FAVORITE_PREVIEW_NAMES
                } more`
              : favoriteNames.join(", ")
    const customMeta =
        customModels.length > 0
            ? countModels(customModels.length)
            : hasOpenRouter
              ? "Add any model from OpenRouter's catalog"
              : "Set up OpenRouter BYOK to add any model from its catalog"
    const builtInMeta = builtInDescription
        ? `${countModels(builtInModels.length)} · ${builtInDescription}`
        : countModels(builtInModels.length)
    const unavailableMeta = sharedUnavailableReason
        ? `${countModels(unavailableBuiltIns.length)} · ${sharedUnavailableReason}`
        : countModels(unavailableBuiltIns.length)

    const overview = (
        <Card className="gap-0 overflow-hidden py-0 shadow-none">
            <ul>
                <SectionNavRow
                    icon={Star}
                    title="Favorites"
                    meta={favoritesMeta}
                    onOpen={() => openSection("favorites")}
                />
                <SectionNavRow
                    icon={Puzzle}
                    title="Custom"
                    meta={customMeta}
                    onOpen={() => openSection("custom")}
                />
                <SectionNavRow
                    icon={Boxes}
                    title="Built-In"
                    meta={builtInMeta}
                    onOpen={() => openSection("built-in")}
                />
                {unavailableBuiltIns.length > 0 && (
                    <SectionNavRow
                        icon={CircleOff}
                        title="Unavailable"
                        meta={unavailableMeta}
                        onOpen={() => openSection("unavailable")}
                    />
                )}
            </ul>
        </Card>
    )

    const favoritesSection = (
        <SectionView
            title="Favorites"
            description="Drag to set the order models appear in the model picker."
            backLabel="Models"
            onBack={toOverview}
        >
            <ReorderableFavoritesList
                items={favoriteModelItems}
                emptyMessage="No favorite models yet. Star one in Built-in, Custom, or the model picker."
                onReorder={(nextDisplayIds) => reorderFavorites([...nextDisplayIds].reverse())}
                onRemove={toggleFavorite}
            />
        </SectionView>
    )

    const customSection = (
        <SectionView
            title="Custom"
            action={customAction}
            stackAction={stacksCustomAction}
            backLabel="Models"
            onBack={toOverview}
        >
            {customModels.length === 0 && !isAdding && (
                <p className="text-muted-foreground text-sm">
                    {hasOpenRouter
                        ? "Add any model from OpenRouter's catalog."
                        : "Set up OpenRouter BYOK to add any model from its catalog."}
                </p>
            )}

            {isAdding && (
                <CustomModelForm
                    idPrefix="new-custom-model"
                    initial={{ ...EMPTY_CUSTOM_MODEL, providerId: addingProviderId }}
                    providerOptions={providerOptions}
                    currentProviders={currentProviders}
                    saveLabel="Add Model"
                    savingLabel="Adding..."
                    onSave={async (data) => {
                        await saveCustomModel(`custom-${Date.now()}`, data, "added")
                        setAddingProviderId(null)
                    }}
                    onCancel={() => setAddingProviderId(null)}
                />
            )}

            {customModels.map(([id, model]) => {
                const name = model.name || model.modelId

                if (editingId === id) {
                    return (
                        <CustomModelForm
                            key={id}
                            idPrefix={id}
                            initial={{
                                name: model.name || "",
                                modelId: model.modelId,
                                providerId: model.providerId,
                                contextLength: model.contextLength,
                                maxTokens: model.maxTokens,
                                abilities: normalizeAbilities(model.abilities),
                                enabled: model.enabled,
                                description: model.description,
                                reasoningEfforts: model.reasoningEfforts,
                                defaultReasoningEffort: model.defaultReasoningEffort
                            }}
                            providerOptions={providerOptions}
                            currentProviders={currentProviders}
                            onSave={async (data) => {
                                await saveCustomModel(id, data, "updated")
                                setEditingId(null)
                            }}
                            onCancel={() => setEditingId(null)}
                        />
                    )
                }

                const providerAvailable = isCustomModelProviderAvailable(
                    model.providerId,
                    currentProviders
                )
                const catalogStatus = userSettings.customModelCatalog?.[id]

                return (
                    <ModelRow
                        key={id}
                        name={name}
                        badges={
                            catalogStatus?.expirationDate && !catalogStatus.unavailableReason ? (
                                <ModelExpiryBadge
                                    expirationDate={catalogStatus.expirationDate}
                                    className="px-1.5 text-xs"
                                />
                            ) : undefined
                        }
                        abilities={normalizeAbilities(model.abilities)}
                        dimmed={
                            !model.enabled ||
                            !providerAvailable ||
                            Boolean(catalogStatus?.unavailableReason)
                        }
                        meta={
                            catalogStatus?.unavailableReason ? (
                                <span className="text-muted-foreground text-xs">
                                    {catalogStatus.unavailableReason}
                                </span>
                            ) : model.enabled ? (
                                <span
                                    className={cn(
                                        "text-xs",
                                        providerAvailable
                                            ? "text-foreground"
                                            : "text-muted-foreground"
                                    )}
                                >
                                    {providerAvailable
                                        ? getProviderLabel(model.providerId)
                                        : `${getProviderLabel(model.providerId)} is off`}
                                </span>
                            ) : (
                                <StatusDot active={false} label="Hidden" />
                            )
                        }
                        actions={
                            <>
                                {(favoriteModelIdSet.has(id) ||
                                    (model.enabled &&
                                        providerAvailable &&
                                        !catalogStatus?.unavailableReason &&
                                        pickerChatModelsById.has(id))) && (
                                    <SettingsFavoriteStarButton
                                        name={name}
                                        isFavorite={favoriteModelIdSet.has(id)}
                                        canAddFavorite={canAddFavorite}
                                        maxFavorites={MAX_FAVORITES.model}
                                        onToggle={() => toggleFavorite(id)}
                                    />
                                )}
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    aria-label={`Edit ${name}`}
                                    onClick={() => {
                                        setAddingProviderId(null)
                                        setEditingId(id)
                                    }}
                                >
                                    <Pencil className="size-4" />
                                </Button>
                                <AlertDialog>
                                    <AlertDialogTrigger asChild>
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            aria-label={`Delete ${name}`}
                                            className="text-destructive hover:text-destructive"
                                        >
                                            <Trash2 className="size-4" />
                                        </Button>
                                    </AlertDialogTrigger>
                                    <AlertDialogContent>
                                        <AlertDialogHeader>
                                            <AlertDialogTitle>Delete {name}?</AlertDialogTitle>
                                            <AlertDialogDescription>
                                                This can't be undone.
                                            </AlertDialogDescription>
                                        </AlertDialogHeader>
                                        <AlertDialogFooter>
                                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                                            <AlertDialogAction
                                                onClick={() => void handleDeleteCustomModel(id)}
                                                variant="destructive"
                                            >
                                                Delete
                                            </AlertDialogAction>
                                        </AlertDialogFooter>
                                    </AlertDialogContent>
                                </AlertDialog>
                            </>
                        }
                    />
                )
            })}
        </SectionView>
    )

    const builtInFavoriteButton = (model: DisplayModel) =>
        isChatModel(model) ? (
            <SettingsFavoriteStarButton
                name={model.name}
                isFavorite={favoriteModelIdSet.has(model.id)}
                canAddFavorite={canAddFavorite}
                maxFavorites={MAX_FAVORITES.model}
                onToggle={() => toggleFavorite(model.id)}
            />
        ) : undefined

    const builtInSection = openModel ? (
        <ModelDetailView
            model={openModel as SharedModel}
            currentProviders={currentProviders}
            favoriteButton={builtInFavoriteButton(openModel)}
            backLabel="Built-In"
            onBack={() => openSection("built-in")}
        />
    ) : (
        <SectionView
            title="Built-In"
            description={builtInDescription}
            backLabel="Models"
            onBack={toOverview}
        >
            {builtInModels.map((model) => (
                <BuiltInModelRow
                    key={model.id}
                    model={model}
                    actions={builtInFavoriteButton(model)}
                    wasOpen={model.id === lastOpenedModelRef.current}
                />
            ))}
        </SectionView>
    )

    const unavailableSection = (
        <SectionView
            title="Unavailable"
            description={sharedUnavailableReason}
            backLabel="Models"
            onBack={toOverview}
        >
            {unavailableBuiltIns.map((model) => (
                <SharedModelRow
                    key={model.id}
                    model={model}
                    dimmed
                    meta={
                        sharedUnavailableReason ? undefined : (
                            <span className="text-muted-foreground text-xs">
                                {getUnavailableReason(model)}
                            </span>
                        )
                    }
                />
            ))}
        </SectionView>
    )

    return (
        <SectionSwitcher view={openModel ? `built-in:${openModel.id}` : (view ?? "overview")}>
            {view === "favorites"
                ? favoritesSection
                : view === "custom"
                  ? customSection
                  : view === "built-in"
                    ? builtInSection
                    : view === "unavailable"
                      ? unavailableSection
                      : overview}
        </SectionSwitcher>
    )
}
