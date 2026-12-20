import { Button } from "@/components/ui/button"
import { Command, CommandGroup, CommandItem, CommandList } from "@/components/ui/command"
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card"
import {
    ResponsivePopover,
    ResponsivePopoverContent,
    ResponsivePopoverTrigger
} from "@/components/ui/responsive-popover"
import {
    FlyoutPageSwap,
    MagicFlyoutLockedRow,
    SkillsFlyoutPage,
    SkillsFlyoutRow
} from "@/components/skills/skills-flyout"
import { Switch } from "@/components/ui/switch"
import { api } from "@/convex/_generated/api"
import { useSession } from "@/hooks/auth-hooks"
import { useChatMagic } from "@/hooks/use-chat-magic"
import { useChatSkillPicker } from "@/hooks/use-chat-skill-picker"
import { useIsMobile } from "@/hooks/use-mobile"
import { useComposerModelStore as useModelStore } from "@/components/composer/model-context"
import {
    IMAGE_RESOLUTION_OPTIONS,
    type ImageDefaultResolution,
    MAX_DEFAULT_VARIANTS
} from "@/lib/image-generation-defaults"
import { captureBrowserEvent } from "@/lib/telemetry/browser"
import { TELEMETRY_EVENTS } from "@/lib/telemetry/events"
import type { AbilityId } from "@/lib/tool-abilities"
import {
    DEFAULT_TOOL_CALL_LIMIT_PER_TURN,
    MAX_TOOL_CALL_LIMIT_PER_TURN,
    MIN_TOOL_CALL_LIMIT_PER_TURN,
    clampToolCallLimitPerTurn
} from "@/lib/tool-call-limit"
import { cn } from "@/lib/utils"
import { useConvexMutation, useConvexQuery } from "@convex-dev/react-query"
import {
    BrainCircuit,
    CircleHelp,
    Globe,
    Image,
    Settings2,
    Sigma,
    SquareTerminal
} from "lucide-react"
import { memo, useId, useState } from "react"
import { toast } from "sonner"

type ToolSelectorPopoverProps = {
    // The chat the composer belongs to, once it has one.
    threadId?: string
    enabledTools: AbilityId[]
    onEnabledToolsChange: (tools: AbilityId[]) => void
    modelSupportsFunctionCalling: boolean
    modelSupportsVision: boolean
    selectedModel: string | null
    className?: string
    tone?: "default" | "on-primary"
    open?: boolean
    onOpenChange?: (open: boolean) => void
}

function WebSearchInfoContent({ available }: { available: boolean }) {
    return (
        <div className="space-y-3 p-4 pt-5 text-sm md:p-3">
            <div>
                <div className="font-medium text-foreground">Web Search</div>
                <p className="mt-1 text-muted-foreground text-xs">
                    Searches the live web and returns concise results with source links.
                </p>
            </div>

            <div className="space-y-1 text-xs">
                <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">Status</span>
                    <span className="font-medium text-foreground">
                        {available ? "Available" : "Unavailable"}
                    </span>
                </div>
            </div>
        </div>
    )
}

function WebSearchInfoButton({ isMobile, available }: { isMobile: boolean; available: boolean }) {
    const [open, setOpen] = useState(false)
    const trigger = (
        <button
            type="button"
            aria-label="Show Web Search Configuration"
            className="inline-flex size-6 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            style={{ borderRadius: "var(--radius-xl)" }}
            onPointerDown={(event) => {
                event.stopPropagation()
            }}
            onClick={(event) => {
                event.preventDefault()
                event.stopPropagation()
                if (isMobile) setOpen(true)
            }}
        >
            <CircleHelp className="size-3.5" />
        </button>
    )

    const content = <WebSearchInfoContent available={available} />

    if (isMobile) {
        return (
            <ResponsivePopover open={open} onOpenChange={setOpen} nested>
                <ResponsivePopoverTrigger asChild>{trigger}</ResponsivePopoverTrigger>
                <ResponsivePopoverContent
                    className="z-[91] p-0"
                    overlayClassName="z-[90]"
                    title="Web Search"
                    description="Selected provider and configured keys"
                >
                    {content}
                </ResponsivePopoverContent>
            </ResponsivePopover>
        )
    }

    return (
        <HoverCard openDelay={120} closeDelay={120}>
            <HoverCardTrigger asChild>{trigger}</HoverCardTrigger>
            <HoverCardContent align="start" side="right" sideOffset={12} className="w-80 p-0">
                {content}
            </HoverCardContent>
        </HoverCard>
    )
}

function CodeExecutionInfoButton({
    isMobile,
    available
}: {
    isMobile: boolean
    available: boolean
}) {
    const [open, setOpen] = useState(false)
    const trigger = (
        <button
            type="button"
            aria-label="Show Code Execution Details"
            className="inline-flex size-6 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            style={{ borderRadius: "var(--radius-xl)" }}
            onPointerDown={(event) => {
                event.stopPropagation()
            }}
            onClick={(event) => {
                event.preventDefault()
                event.stopPropagation()
                if (isMobile) setOpen(true)
            }}
        >
            <CircleHelp className="size-3.5" />
        </button>
    )
    const content = (
        <div className="space-y-3 p-4 pt-5 text-sm md:p-3">
            <div>
                <div className="font-bold text-foreground">Code Execution</div>
                <p className="mt-1 text-muted-foreground text-xs">
                    Runs code to process data, edit code, and create downloadable files like PDFs
                    and spreadsheets.
                </p>
                <p className="mt-2 font-bold text-destructive text-xs">
                    Warning: May consume usage significantly faster. Use for research and code.
                </p>
            </div>
            <div className="flex justify-between gap-4 text-xs">
                <span className="text-muted-foreground">Status</span>
                <span className="font-medium text-foreground">
                    {available ? "Available" : "Unavailable"}
                </span>
            </div>
        </div>
    )

    if (isMobile) {
        return (
            <ResponsivePopover open={open} onOpenChange={setOpen} nested>
                <ResponsivePopoverTrigger asChild>{trigger}</ResponsivePopoverTrigger>
                <ResponsivePopoverContent
                    className="z-[91] p-0"
                    overlayClassName="z-[90]"
                    title="Code Execution"
                    description="Sandbox capabilities and usage warning"
                >
                    {content}
                </ResponsivePopoverContent>
            </ResponsivePopover>
        )
    }

    return (
        <HoverCard openDelay={120} closeDelay={120}>
            <HoverCardTrigger asChild>{trigger}</HoverCardTrigger>
            <HoverCardContent align="start" side="right" sideOffset={12} className="w-80 p-0">
                {content}
            </HoverCardContent>
        </HoverCard>
    )
}

function MathematicalInstrumentsInfoButton({
    isMobile,
    available
}: {
    isMobile: boolean
    available: boolean
}) {
    const [open, setOpen] = useState(false)
    const trigger = (
        <button
            type="button"
            aria-label="Show Math Kit Details"
            className="inline-flex size-6 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            style={{ borderRadius: "var(--radius-xl)" }}
            onPointerDown={(event) => {
                event.stopPropagation()
            }}
            onClick={(event) => {
                event.preventDefault()
                event.stopPropagation()
                if (isMobile) setOpen(true)
            }}
        >
            <CircleHelp className="size-3.5" />
        </button>
    )
    const content = (
        <div className="space-y-3 p-4 pt-5 text-sm md:p-3">
            <div>
                <div className="font-medium text-foreground">Math Kit</div>
                <p className="mt-1 text-muted-foreground text-xs">
                    A full suite of mathematical instruments. Draw and view gorgeous graphs &
                    charts, solve equations, and perform advanced calculations.
                </p>
            </div>
            <div className="flex justify-between gap-4 text-xs">
                <span className="text-muted-foreground">Status</span>
                <span className="font-medium text-foreground">
                    {available ? "Available" : "Unavailable"}
                </span>
            </div>
        </div>
    )

    if (isMobile) {
        return (
            <ResponsivePopover open={open} onOpenChange={setOpen} nested>
                <ResponsivePopoverTrigger asChild>{trigger}</ResponsivePopoverTrigger>
                <ResponsivePopoverContent
                    className="z-[91] p-0"
                    overlayClassName="z-[90]"
                    title="Math Kit"
                    description="Calculation and visualization details"
                >
                    {content}
                </ResponsivePopoverContent>
            </ResponsivePopover>
        )
    }

    return (
        <HoverCard openDelay={120} closeDelay={120}>
            <HoverCardTrigger asChild>{trigger}</HoverCardTrigger>
            <HoverCardContent align="start" side="right" sideOffset={12} className="w-80 p-0">
                {content}
            </HoverCardContent>
        </HoverCard>
    )
}

function MemoryInfoButton({ isMobile, available }: { isMobile: boolean; available: boolean }) {
    const [open, setOpen] = useState(false)
    const trigger = (
        <button
            type="button"
            aria-label="Show Memory Details"
            className="inline-flex size-6 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            style={{ borderRadius: "var(--radius-xl)" }}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
                event.preventDefault()
                event.stopPropagation()
                if (isMobile) setOpen(true)
            }}
        >
            <CircleHelp className="size-3.5" />
        </button>
    )
    const content = (
        <div className="space-y-3 p-4 pt-5 text-sm md:p-3">
            <div>
                <div className="font-medium text-foreground">Memory</div>
                <p className="mt-1 text-muted-foreground text-xs">
                    Remember useful details for future chats. You can review or forget anything
                    saved to Memory.
                </p>
            </div>
            <div className="flex justify-between gap-4 text-xs">
                <span className="text-muted-foreground">Status</span>
                <span className="font-medium text-foreground">
                    {available ? "Available" : "Unavailable"}
                </span>
            </div>
        </div>
    )

    if (isMobile) {
        return (
            <ResponsivePopover open={open} onOpenChange={setOpen} nested>
                <ResponsivePopoverTrigger asChild>{trigger}</ResponsivePopoverTrigger>
                <ResponsivePopoverContent
                    className="z-[91] p-0"
                    overlayClassName="z-[90]"
                    title="Memory"
                    description="What Memory does and whether it is available"
                >
                    {content}
                </ResponsivePopoverContent>
            </ResponsivePopover>
        )
    }

    return (
        <HoverCard openDelay={120} closeDelay={120}>
            <HoverCardTrigger asChild>{trigger}</HoverCardTrigger>
            <HoverCardContent align="start" side="right" sideOffset={12} className="w-80 p-0">
                {content}
            </HoverCardContent>
        </HoverCard>
    )
}

function ToolCallLimitInfoButton({ isMobile }: { isMobile: boolean }) {
    const content = (
        <div className="p-3 text-sm">
            <div className="font-medium text-foreground">Tool Calls</div>
            <p className="mt-1 text-muted-foreground text-xs">
                Global per-turn limit across all tools.
            </p>
        </div>
    )

    if (isMobile) {
        return null
    }

    return (
        <HoverCard openDelay={120} closeDelay={120}>
            <HoverCardTrigger asChild>
                <button
                    type="button"
                    aria-label="Show Tool Call Limit Details"
                    className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                    onPointerDown={(event) => {
                        event.stopPropagation()
                    }}
                    onClick={(event) => {
                        event.preventDefault()
                        event.stopPropagation()
                    }}
                >
                    <CircleHelp className="size-3.5" />
                </button>
            </HoverCardTrigger>
            <HoverCardContent align="start" side="right" sideOffset={12} className="w-64 p-0">
                {content}
            </HoverCardContent>
        </HoverCard>
    )
}

function SilkScreenInfoButton({ isMobile, available }: { isMobile: boolean; available: boolean }) {
    const [open, setOpen] = useState(false)
    const content = (
        <div className="space-y-3 p-4 pt-5 text-sm md:p-3">
            <div>
                <div className="font-medium text-foreground">SilkScreen</div>
                <p className="mt-1 text-muted-foreground text-xs">
                    In-chat image generation when you ask to create images.
                </p>
            </div>
            <div className="space-y-1 text-xs">
                <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">Tool Call</span>
                    <span className="font-medium text-foreground">Free</span>
                </div>
                <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">Status</span>
                    <span className="font-medium text-foreground">
                        {available ? "Available" : "Needs vision + tools"}
                    </span>
                </div>
            </div>
        </div>
    )
    const trigger = (
        <button
            type="button"
            aria-label="Show SilkScreen Image Preparation Details"
            className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            onPointerDown={(event) => {
                event.stopPropagation()
            }}
            onClick={(event) => {
                event.preventDefault()
                event.stopPropagation()
                if (isMobile) setOpen(true)
            }}
        >
            <CircleHelp className="size-3.5" />
        </button>
    )

    if (isMobile) {
        return (
            <ResponsivePopover open={open} onOpenChange={setOpen} nested>
                <ResponsivePopoverTrigger asChild>{trigger}</ResponsivePopoverTrigger>
                <ResponsivePopoverContent
                    className="z-[91] p-0"
                    overlayClassName="z-[90]"
                    title="SilkScreen"
                    description="Image preparation details"
                >
                    {content}
                </ResponsivePopoverContent>
            </ResponsivePopover>
        )
    }

    return (
        <HoverCard openDelay={120} closeDelay={120}>
            <HoverCardTrigger asChild>{trigger}</HoverCardTrigger>
            <HoverCardContent align="start" side="right" sideOffset={12} className="w-80 p-0">
                {content}
            </HoverCardContent>
        </HoverCard>
    )
}

export const ToolSelectorPopover = memo(
    ({
        threadId,
        enabledTools,
        onEnabledToolsChange,
        modelSupportsFunctionCalling,
        modelSupportsVision,
        selectedModel,
        className,
        tone = "default",
        open: controlledOpen,
        onOpenChange
    }: ToolSelectorPopoverProps) => {
        const magicSwitchId = useId()
        const session = useSession()
        const isMobile = useIsMobile()
        const [internalOpen, setInternalOpen] = useState(false)
        const open = controlledOpen ?? internalOpen
        const setOpen = (nextOpen: boolean) => {
            if (controlledOpen === undefined) setInternalOpen(nextOpen)
            onOpenChange?.(nextOpen)
        }
        const skillPicker = useChatSkillPicker(threadId, { enabled: open })
        const magic = useChatMagic(threadId)
        // The skill picker takes the flyout over, in place of the tool list.
        const [pickingSkills, setPickingSkills] = useState(false)
        const showsSkillPicker = pickingSkills && !skillPicker.locked
        const autoSelectTools = useModelStore((state) => state.autoSelectTools)
        const setAutoSelectTools = useModelStore((state) => state.setAutoSelectTools)
        const sessionToolLimit = useModelStore((state) => state.toolCallLimitPerTurn)
        const setSessionToolLimit = useModelStore((state) => state.setToolCallLimitPerTurn)
        const userSettings = useConvexQuery(
            api.settings.getUserSettings,
            session.user?.id ? {} : "skip"
        )
        const updateSettings = useConvexMutation(api.settings.updateUserSettingsPartial)
        const toolAvailability = useConvexQuery(
            api.settings.getToolAvailability,
            session.user?.id ? {} : "skip"
        )

        const activeVariant = tone === "on-primary" ? "ghost" : "default"

        const getButtonStateClassName = (isActive: boolean) => {
            if (tone === "on-primary") {
                return isActive
                    ? "border border-primary-foreground/20 bg-primary-foreground text-primary hover:bg-primary-foreground/90 hover:text-primary"
                    : "border border-primary-foreground/20 bg-primary-foreground/10 text-primary-foreground hover:bg-primary-foreground/20 hover:text-primary-foreground"
            }

            if (!isActive) {
                return "bg-glass-control hover:bg-glass-control-hover"
            }

            return ""
        }

        const webSearchEnabled = enabledTools.includes("web_search")
        const silkScreenAvailable = modelSupportsFunctionCalling && modelSupportsVision
        const webSearchAvailable = Boolean(toolAvailability?.web_search.enabled)
        const codeExecutionAvailable = Boolean(toolAvailability?.code_execution?.enabled)
        const mathematicalInstrumentsAvailable = Boolean(
            toolAvailability?.mathematical_instruments?.enabled
        )
        const memoryAvailable =
            modelSupportsFunctionCalling && Boolean(toolAvailability?.supermemory.enabled)
        const memoryEnabled = memoryAvailable && enabledTools.includes("supermemory")
        const webSearchDisabled = !modelSupportsFunctionCalling || !webSearchAvailable
        const imageDefaults = userSettings?.imageGenerationDefaults
        const defaultImageResolution: ImageDefaultResolution =
            (imageDefaults?.resolution as ImageDefaultResolution | undefined) ?? "1K"
        const defaultImageVariants = imageDefaults?.variants ?? 1
        const updateImageDefaults = async (partial: {
            resolution?: ImageDefaultResolution
            variants?: number
        }) => {
            try {
                await updateSettings({ imageGenerationDefaults: partial })
            } catch (error) {
                toast.error("Failed to update image defaults")
                console.error(error)
            }
        }
        const updateToolCallLimit = async (nextLimit: number, isInteractive: boolean) => {
            if (!isInteractive) {
                return
            }
            if (setSessionToolLimit) {
                setSessionToolLimit(nextLimit)
                return
            }

            try {
                await updateSettings({
                    toolCallLimitPerTurn: nextLimit
                })
            } catch (error) {
                toast.error("Failed to update tool call limit")
                console.error(error)
            }
        }
        const updateTool = (tool: AbilityId, enabled: boolean) => {
            captureBrowserEvent(TELEMETRY_EVENTS.toolToggled, {
                tool_id: tool,
                enabled,
                surface: "desktop_tools",
                model_id: selectedModel
            })
            onEnabledToolsChange(
                enabled
                    ? Array.from(new Set([...enabledTools, tool]))
                    : enabledTools.filter((enabledTool) => enabledTool !== tool)
            )
        }
        const webSearchButton = (
            <Button
                type="button"
                variant={webSearchEnabled ? activeVariant : "ghost"}
                disabled={webSearchDisabled}
                onClick={() => {
                    if (!webSearchDisabled) {
                        updateTool("web_search", !webSearchEnabled)
                    }
                }}
                className={cn(
                    "size-8 shrink-0",
                    getButtonStateClassName(webSearchEnabled),
                    webSearchDisabled && "cursor-not-allowed opacity-50",
                    className
                )}
            >
                <Globe className="size-4" />
            </Button>
        )

        if (!userSettings || !toolAvailability) return webSearchButton

        const handleWebSearchToggle = () => {
            if (webSearchDisabled) return
            updateTool("web_search", !enabledTools.includes("web_search"))
        }

        const handleCodeExecutionToggle = () => {
            if (!modelSupportsFunctionCalling || !codeExecutionAvailable) return

            updateTool("code_execution", !enabledTools.includes("code_execution"))
        }

        const handleMemoryToggle = () => {
            if (!memoryAvailable) return
            updateTool("supermemory", !memoryEnabled)
        }

        const handleMathematicalInstrumentsToggle = () => {
            if (!modelSupportsFunctionCalling || !mathematicalInstrumentsAvailable) return

            updateTool(
                "mathematical_instruments",
                !enabledTools.includes("mathematical_instruments")
            )
        }

        const getActiveToolsCount = () => {
            let count = 0
            if (webSearchAvailable && enabledTools.includes("web_search")) count++
            if (codeExecutionAvailable && enabledTools.includes("code_execution")) count++
            if (
                mathematicalInstrumentsAvailable &&
                enabledTools.includes("mathematical_instruments")
            ) {
                count++
            }
            if (memoryEnabled) count++
            return count
        }

        const activeCount = getActiveToolsCount()
        const effectiveToolCallLimit = clampToolCallLimitPerTurn(
            sessionToolLimit ?? userSettings.toolCallLimitPerTurn,
            { hasEnabledTools: activeCount > 0 }
        )

        return (
            <ResponsivePopover
                open={open}
                onOpenChange={(nextOpen) => {
                    setOpen(nextOpen)
                    if (nextOpen) {
                        setPickingSkills(false)
                        captureBrowserEvent(TELEMETRY_EVENTS.advancedOptionsOpened, {
                            surface: "desktop_tools",
                            enabled_tool_ids: enabledTools
                        })
                    }
                }}
            >
                <ResponsivePopoverTrigger asChild>
                    <Button
                        type="button"
                        variant={activeCount > 0 ? activeVariant : "ghost"}
                        disabled={!modelSupportsFunctionCalling}
                        className={cn(
                            "relative size-8 shrink-0",
                            getButtonStateClassName(activeCount > 0),
                            !modelSupportsFunctionCalling && "cursor-not-allowed opacity-50",
                            className
                        )}
                    >
                        <Settings2 className="size-4" />
                        {activeCount > 0 && (
                            <span className="absolute -top-0.5 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs">
                                {activeCount}
                            </span>
                        )}
                    </Button>
                </ResponsivePopoverTrigger>
                <ResponsivePopoverContent
                    className="p-0 md:w-80"
                    align="start"
                    title="Tool Settings"
                    description="Configure available tools for your conversation"
                >
                    {/* The skill picker takes the tool list's place and gives it back. Both
                        stay mounted, so each is where it was left. */}
                    <FlyoutPageSwap
                        detailOpen={showsSkillPicker}
                        detail={
                            !skillPicker.locked && (
                                <Command
                                    shouldFilter={false}
                                    className="rounded-none bg-transparent md:rounded-md"
                                >
                                    <SkillsFlyoutPage
                                        skills={skillPicker.skills}
                                        selectedSlugs={skillPicker.selectedSlugs}
                                        atLimit={skillPicker.atLimit}
                                        onToggle={skillPicker.toggle}
                                        onBack={() => setPickingSkills(false)}
                                        onBrowse={() => skillPicker.browse(() => setOpen(false))}
                                    />
                                </Command>
                            )
                        }
                    >
                        <Command
                            shouldFilter={false}
                            className="rounded-none bg-transparent md:rounded-md"
                        >
                            {magic.locked ? (
                                <MagicFlyoutLockedRow used={magic.used} />
                            ) : (
                                <label
                                    htmlFor={magicSwitchId}
                                    className="flex cursor-pointer items-center justify-between gap-4 border-border border-b px-4 py-3"
                                >
                                    <span className="min-w-0">
                                        <span className="block font-medium text-sm">Magic</span>
                                        <span className="block text-muted-foreground text-xs">
                                            Preselect tools based on your request
                                        </span>
                                    </span>
                                    <Switch
                                        id={magicSwitchId}
                                        aria-label="Magic"
                                        checked={autoSelectTools}
                                        onCheckedChange={setAutoSelectTools}
                                        disabled={!modelSupportsFunctionCalling}
                                        className="shrink-0"
                                    />
                                </label>
                            )}
                            {(skillPicker.visible || skillPicker.loading) && (
                                <SkillsFlyoutRow
                                    selectedNames={skillPicker.selectedNames}
                                    locked={skillPicker.locked}
                                    loading={skillPicker.loading}
                                    onOpen={() => setPickingSkills(true)}
                                />
                            )}
                            <CommandList>
                                <div>
                                    <CommandGroup heading="Tools">
                                        <CommandItem className="flex items-center justify-between p-3">
                                            <div className="flex min-w-0 items-center gap-3">
                                                <Globe className="h-4 w-4 shrink-0" />
                                                <span className="text-sm">Web Search</span>
                                                <WebSearchInfoButton
                                                    isMobile={isMobile}
                                                    available={webSearchAvailable}
                                                />
                                            </div>
                                            <Switch
                                                checked={
                                                    webSearchAvailable &&
                                                    enabledTools.includes("web_search")
                                                }
                                                onCheckedChange={handleWebSearchToggle}
                                                disabled={webSearchDisabled}
                                            />
                                        </CommandItem>

                                        <CommandItem className="flex items-center justify-between p-3">
                                            <div className="flex min-w-0 items-center gap-3">
                                                <SquareTerminal className="h-4 w-4 shrink-0" />
                                                <span className="text-sm">Code Execution</span>
                                                <CodeExecutionInfoButton
                                                    isMobile={isMobile}
                                                    available={codeExecutionAvailable}
                                                />
                                            </div>
                                            <Switch
                                                checked={
                                                    codeExecutionAvailable &&
                                                    enabledTools.includes("code_execution")
                                                }
                                                onCheckedChange={handleCodeExecutionToggle}
                                                disabled={
                                                    !modelSupportsFunctionCalling ||
                                                    !codeExecutionAvailable
                                                }
                                            />
                                        </CommandItem>

                                        <CommandItem className="flex items-center justify-between p-3">
                                            <div className="flex min-w-0 items-center gap-3">
                                                <Sigma className="h-4 w-4 shrink-0" />
                                                <span className="text-sm">Math Kit</span>
                                                <MathematicalInstrumentsInfoButton
                                                    isMobile={isMobile}
                                                    available={mathematicalInstrumentsAvailable}
                                                />
                                            </div>
                                            <Switch
                                                checked={
                                                    mathematicalInstrumentsAvailable &&
                                                    enabledTools.includes(
                                                        "mathematical_instruments"
                                                    )
                                                }
                                                onCheckedChange={
                                                    handleMathematicalInstrumentsToggle
                                                }
                                                disabled={
                                                    !modelSupportsFunctionCalling ||
                                                    !mathematicalInstrumentsAvailable
                                                }
                                            />
                                        </CommandItem>

                                        <CommandItem className="flex items-center justify-between p-3">
                                            <div className="flex min-w-0 items-center gap-3">
                                                <BrainCircuit className="size-4 shrink-0" />
                                                <span className="text-sm">Memory</span>
                                                <MemoryInfoButton
                                                    isMobile={isMobile}
                                                    available={memoryAvailable}
                                                />
                                            </div>
                                            <Switch
                                                checked={memoryEnabled}
                                                onCheckedChange={handleMemoryToggle}
                                                disabled={!memoryAvailable}
                                            />
                                        </CommandItem>

                                        <CommandItem
                                            className={cn(
                                                "flex items-center justify-between p-3",
                                                !silkScreenAvailable &&
                                                    "cursor-not-allowed opacity-50"
                                            )}
                                        >
                                            <div className="flex min-w-0 items-center gap-3">
                                                <Image className="h-4 w-4 shrink-0" />
                                                <span className="text-sm">SilkScreen</span>
                                                <SilkScreenInfoButton
                                                    isMobile={isMobile}
                                                    available={silkScreenAvailable}
                                                />
                                            </div>
                                            <span className="shrink-0 text-muted-foreground text-xs">
                                                {silkScreenAvailable ? "Auto" : "Unavailable"}
                                            </span>
                                        </CommandItem>
                                    </CommandGroup>

                                    <CommandGroup heading="Image Defaults">
                                        <CommandItem
                                            className={cn(
                                                "flex items-center justify-between gap-3 p-3",
                                                !silkScreenAvailable &&
                                                    "cursor-not-allowed opacity-50"
                                            )}
                                        >
                                            <span className="text-sm">Resolution</span>
                                            <div className="flex items-center gap-1">
                                                {IMAGE_RESOLUTION_OPTIONS.map((option) => {
                                                    const isActive =
                                                        defaultImageResolution === option
                                                    return (
                                                        <button
                                                            key={option}
                                                            type="button"
                                                            disabled={!silkScreenAvailable}
                                                            className={cn(
                                                                "flex h-6 min-w-9 items-center justify-center rounded border px-2 text-xs tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-40",
                                                                isActive
                                                                    ? "border-primary bg-primary text-primary-foreground"
                                                                    : "border-border/60 text-foreground hover:bg-muted/60"
                                                            )}
                                                            onClick={() => {
                                                                if (!silkScreenAvailable) return
                                                                void updateImageDefaults({
                                                                    resolution: option
                                                                })
                                                            }}
                                                        >
                                                            {option}
                                                        </button>
                                                    )
                                                })}
                                            </div>
                                        </CommandItem>

                                        <CommandItem
                                            className={cn(
                                                "flex items-center justify-between gap-3 p-3",
                                                !silkScreenAvailable &&
                                                    "cursor-not-allowed opacity-50"
                                            )}
                                        >
                                            <span className="text-sm">Variants</span>
                                            <div className="flex items-center gap-2">
                                                <button
                                                    type="button"
                                                    className="flex h-6 w-6 items-center justify-center rounded border border-border/60 text-foreground transition-colors hover:bg-muted/60 disabled:cursor-not-allowed disabled:opacity-40"
                                                    disabled={
                                                        !silkScreenAvailable ||
                                                        defaultImageVariants <= 1
                                                    }
                                                    onClick={() => {
                                                        if (!silkScreenAvailable) return
                                                        void updateImageDefaults({
                                                            variants: Math.max(
                                                                1,
                                                                defaultImageVariants - 1
                                                            )
                                                        })
                                                    }}
                                                >
                                                    -
                                                </button>
                                                <div className="min-w-6 text-center text-sm tabular-nums">
                                                    {defaultImageVariants}
                                                </div>
                                                <button
                                                    type="button"
                                                    className="flex h-6 w-6 items-center justify-center rounded border border-border/60 text-foreground transition-colors hover:bg-muted/60 disabled:cursor-not-allowed disabled:opacity-40"
                                                    disabled={
                                                        !silkScreenAvailable ||
                                                        defaultImageVariants >= MAX_DEFAULT_VARIANTS
                                                    }
                                                    onClick={() => {
                                                        if (!silkScreenAvailable) return
                                                        void updateImageDefaults({
                                                            variants: Math.min(
                                                                MAX_DEFAULT_VARIANTS,
                                                                defaultImageVariants + 1
                                                            )
                                                        })
                                                    }}
                                                >
                                                    +
                                                </button>
                                            </div>
                                        </CommandItem>
                                    </CommandGroup>

                                    <CommandGroup heading="Limits">
                                        <CommandItem
                                            className={cn(
                                                "flex items-center justify-between gap-3 p-3",
                                                activeCount === 0 && "cursor-not-allowed opacity-50"
                                            )}
                                        >
                                            <div className="flex min-w-0 items-center gap-2">
                                                <span className="text-sm">Tool Calls</span>
                                                <ToolCallLimitInfoButton isMobile={isMobile} />
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <button
                                                    type="button"
                                                    className="flex h-6 w-6 items-center justify-center rounded border border-border/60 text-foreground transition-colors hover:bg-muted/60 disabled:cursor-not-allowed disabled:opacity-40"
                                                    disabled={
                                                        activeCount === 0 ||
                                                        effectiveToolCallLimit <=
                                                            MIN_TOOL_CALL_LIMIT_PER_TURN
                                                    }
                                                    onClick={() => {
                                                        void updateToolCallLimit(
                                                            Math.max(
                                                                MIN_TOOL_CALL_LIMIT_PER_TURN,
                                                                effectiveToolCallLimit - 1
                                                            ),
                                                            activeCount > 0
                                                        )
                                                    }}
                                                >
                                                    -
                                                </button>
                                                <div className="min-w-7 text-center text-sm tabular-nums">
                                                    {effectiveToolCallLimit ||
                                                        DEFAULT_TOOL_CALL_LIMIT_PER_TURN}
                                                </div>
                                                <button
                                                    type="button"
                                                    className="flex h-6 w-6 items-center justify-center rounded border border-border/60 text-foreground transition-colors hover:bg-muted/60 disabled:cursor-not-allowed disabled:opacity-40"
                                                    disabled={
                                                        activeCount === 0 ||
                                                        effectiveToolCallLimit >=
                                                            MAX_TOOL_CALL_LIMIT_PER_TURN
                                                    }
                                                    onClick={() => {
                                                        void updateToolCallLimit(
                                                            Math.min(
                                                                MAX_TOOL_CALL_LIMIT_PER_TURN,
                                                                effectiveToolCallLimit + 1
                                                            ),
                                                            activeCount > 0
                                                        )
                                                    }}
                                                >
                                                    +
                                                </button>
                                            </div>
                                        </CommandItem>
                                    </CommandGroup>

                                    {!modelSupportsFunctionCalling && (
                                        <div className="px-4 py-3 text-center text-muted-foreground text-sm">
                                            Current model doesn't support function calling
                                        </div>
                                    )}
                                </div>
                            </CommandList>
                        </Command>
                    </FlyoutPageSwap>
                </ResponsivePopoverContent>
            </ResponsivePopover>
        )
    }
)
