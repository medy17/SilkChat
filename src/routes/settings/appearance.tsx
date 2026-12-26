import { EmptyStateArtwork } from "@/components/empty-state-artwork"
import { GlassSettings } from "@/components/settings/glass-settings"
import { InteractionSettings } from "@/components/settings/interaction-settings"
import { PandaSettings } from "@/components/settings/panda-settings"
import { SettingsLayout } from "@/components/settings/settings-layout"
import { ThemeGridSkeleton } from "@/components/settings/settings-skeletons"
import { ImportThemeDialog } from "@/components/themes/import-theme-dialog"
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
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useThemeManagement } from "@/hooks/use-theme-management"
import { useChatWidthStore } from "@/lib/chat-width-store"
import { COLLAPSED_IMPORTED_THEME_COUNT } from "@/lib/imported-theme-limits"
import { useMessageFooterStore } from "@/lib/message-footer-store"
import { DEFAULT_THEME_PRESET, LEGACY_GREEN_THEME_PRESET } from "@/lib/theme-store"
import { type FetchedTheme, extractThemeColors } from "@/lib/theme-utils"
import { cn } from "@/lib/utils"
import { createFileRoute } from "@tanstack/react-router"
import {
    CheckCircle,
    ChevronDown,
    ChevronUp,
    ExternalLinkIcon,
    MonitorIcon,
    MoonIcon,
    PlusIcon,
    RectangleHorizontal,
    Search,
    ShuffleIcon,
    Square,
    SunIcon,
    Trash2
} from "lucide-react"
import { memo, useState } from "react"

type ThemeCardProps = {
    theme: FetchedTheme
    isSelected: boolean
    onSelect: (theme: FetchedTheme) => void
    onDelete?: (url: string) => void
    currentMode: "light" | "dark"
}

export const Route = createFileRoute("/settings/appearance")({
    component: AppearanceSettings
})

const ThemeCard = memo(({ theme, isSelected, onSelect, onDelete, currentMode }: ThemeCardProps) => {
    const colors =
        "error" in theme && theme.error
            ? []
            : "preset" in theme
              ? extractThemeColors(theme.preset, currentMode)
              : []

    const isCustomTheme = theme.type === "custom"

    return (
        <Card
            className={cn(
                "group relative overflow-hidden p-0",
                isSelected
                    ? "bg-primary/5 ring-1 ring-primary/20"
                    : "hover:ring-1 hover:ring-border",
                "error" in theme && theme.error && "cursor-not-allowed opacity-50"
            )}
        >
            <button
                type="button"
                className="flex w-full items-center justify-between p-4 pb-0 text-left"
                onClick={() => !("error" in theme && theme.error) && onSelect(theme)}
                disabled={"error" in theme && !!theme.error}
            >
                <div className="min-w-0 flex-1">
                    <div className={cn("mb-3 flex items-center gap-2", onDelete && "pr-8")}>
                        <h4 className="truncate font-medium text-foreground text-sm">
                            {theme.name}
                        </h4>
                        {isSelected && (
                            <CheckCircle className="size-4 flex-shrink-0 text-primary" />
                        )}
                    </div>

                    {colors.length > 0 && (
                        <div className="-mx-4 flex h-3 overflow-hidden rounded-sm bg-background/50">
                            {colors.map((color, index) => (
                                <div
                                    key={index}
                                    className="flex-1"
                                    style={{
                                        backgroundColor: color
                                    }}
                                />
                            ))}
                        </div>
                    )}

                    {"error" in theme && theme.error && (
                        <div className="mt-2 font-medium text-destructive text-xs">
                            Error: {theme.error}
                        </div>
                    )}
                </div>
            </button>
            {isCustomTheme && onDelete && (
                <AlertDialog>
                    <AlertDialogTrigger asChild>
                        <Button
                            variant="ghost"
                            size="icon"
                            className="absolute top-2 right-2 size-7 text-muted-foreground opacity-100 transition-opacity hover:bg-destructive hover:text-destructive-foreground [@media(hover:hover)_and_(pointer:fine)]:opacity-0 [@media(hover:hover)_and_(pointer:fine)]:group-focus-within:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:group-hover:opacity-100"
                            aria-label={`Remove ${theme.name}`}
                        >
                            <Trash2 className="size-3.5" />
                        </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>Remove Theme?</AlertDialogTitle>
                            <AlertDialogDescription>
                                Remove “{theme.name}” from My Themes? It’ll also disappear from your
                                other devices.
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction
                                onClick={() => onDelete(theme.url)}
                                variant="destructive"
                            >
                                Remove
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
            )}
        </Card>
    )
})

function AppearanceSettings() {
    const [isImportDialogOpen, setIsImportDialogOpen] = useState(false)
    const [showAllImportedThemes, setShowAllImportedThemes] = useState(false)
    const { chatWidthState, setChatWidth } = useChatWidthStore()
    const { footerMode, setFooterMode } = useMessageFooterStore()

    const {
        session,
        themeState,
        resolvedMode,
        searchQuery,
        setSearchQuery,
        selectedThemeUrl,
        isDefaultThemeSelected,
        isLegacyGreenThemeSelected,
        isLoadingThemes,
        filteredThemes,
        customThemes,
        builtInThemes,
        maxImportedThemes,
        canImportTheme,
        handleThemeImported,
        handleThemeSelect,
        handleThemeDelete,
        setMode,
        resetToDefaultTheme,
        selectLegacyGreenTheme,
        randomizeTheme
    } = useThemeManagement()
    const defaultThemeColors = extractThemeColors(DEFAULT_THEME_PRESET, resolvedMode)
    const legacyGreenThemeColors = extractThemeColors(LEGACY_GREEN_THEME_PRESET, resolvedMode)
    const visibleCustomThemes =
        searchQuery || showAllImportedThemes
            ? customThemes
            : customThemes.slice(0, COLLAPSED_IMPORTED_THEME_COUNT)

    if (!session.user?.id) {
        return (
            <SettingsLayout
                title="Look & Feel"
                description="Customize how SilkChat looks and feels."
            >
                <div className="flex items-center justify-center py-12">
                    <p className="text-muted-foreground">
                        Sign in to manage your look and feel settings.
                    </p>
                </div>
            </SettingsLayout>
        )
    }

    return (
        <SettingsLayout title="Look & Feel" description="Customize how SilkChat looks and feels.">
            <ImportThemeDialog
                open={isImportDialogOpen}
                onOpenChange={setIsImportDialogOpen}
                onThemeImported={handleThemeImported}
                canImport={canImportTheme}
                maxImportedThemes={maxImportedThemes}
            />

            <div className="space-y-8">
                {/* Display Mode Section */}
                <div className="space-y-4">
                    <div>
                        <h3 className="font-semibold text-foreground">Display Mode</h3>
                        <p className="mt-1 text-muted-foreground text-sm">
                            Choose light, dark, or match your system
                        </p>
                    </div>

                    <div className="grid max-w-3xl grid-cols-1 gap-3 sm:grid-cols-3">
                        <Card
                            className={cn(
                                "cursor-pointer border-0 bg-muted/20 p-4 transition-all duration-200 hover:bg-muted/40",
                                themeState.currentMode === "system"
                                    ? "bg-primary/5 ring-1 ring-primary/20"
                                    : "hover:ring-1 hover:ring-border"
                            )}
                            onClick={() => setMode("system")}
                        >
                            <div className="flex items-center gap-3">
                                <div className="flex size-8 items-center justify-center rounded-full bg-background">
                                    <MonitorIcon className="size-4 text-foreground" />
                                </div>
                                <div className="flex-1">
                                    <div className="flex items-center gap-2">
                                        <Label className="cursor-pointer font-medium text-foreground">
                                            System
                                        </Label>
                                        {themeState.currentMode === "system" && (
                                            <CheckCircle className="ml-auto size-4 text-primary" />
                                        )}
                                    </div>
                                </div>
                            </div>
                        </Card>

                        <Card
                            className={cn(
                                "cursor-pointer border-0 bg-muted/20 p-4 transition-all duration-200 hover:bg-muted/40",
                                themeState.currentMode === "light"
                                    ? "bg-primary/5 ring-1 ring-primary/20"
                                    : "hover:ring-1 hover:ring-border"
                            )}
                            onClick={() => setMode("light")}
                        >
                            <div className="flex items-center gap-3">
                                <div className="flex size-8 items-center justify-center rounded-full bg-background">
                                    <SunIcon className="h-4 w-4 text-foreground" />
                                </div>
                                <div className="flex-1">
                                    <div className="flex items-center gap-2">
                                        <Label className="cursor-pointer font-medium text-foreground">
                                            Light
                                        </Label>
                                        {themeState.currentMode === "light" && (
                                            <CheckCircle className="ml-auto size-4 text-primary" />
                                        )}
                                    </div>
                                </div>
                            </div>
                        </Card>

                        <Card
                            className={cn(
                                "cursor-pointer border-0 bg-muted/20 p-4 transition-all duration-200 hover:bg-muted/40",
                                themeState.currentMode === "dark"
                                    ? "bg-primary/5 ring-1 ring-primary/20"
                                    : "hover:ring-1 hover:ring-border"
                            )}
                            onClick={() => setMode("dark")}
                        >
                            <div className="flex items-center gap-3">
                                <div className="flex size-8 items-center justify-center rounded-full bg-background">
                                    <MoonIcon className="h-4 w-4 text-foreground" />
                                </div>
                                <div className="flex-1">
                                    <div className="flex items-center gap-2">
                                        <Label className="cursor-pointer font-medium text-foreground">
                                            Dark
                                        </Label>
                                        {themeState.currentMode === "dark" && (
                                            <CheckCircle className="ml-auto size-4 text-primary" />
                                        )}
                                    </div>
                                </div>
                            </div>
                        </Card>
                    </div>
                </div>

                <div className="space-y-4">
                    <div>
                        <h3 className="font-semibold text-foreground">Information Density</h3>
                        <p className="mt-1 text-muted-foreground text-sm">
                            Choose how much behind-the-scenes detail SilkChat surfaces while you
                            chat.
                        </p>
                    </div>

                    <div
                        className="grid max-w-3xl grid-cols-1 gap-3 sm:grid-cols-3"
                        role="radiogroup"
                        aria-label="Information Density"
                    >
                        {(
                            [
                                {
                                    value: "simple",
                                    label: "Model Only",
                                    description: "Show the model and its relative cost range.",
                                    previewWidths: ["w-20"]
                                },
                                {
                                    value: "nerd",
                                    label: "Stats for Nerds",
                                    description:
                                        "Add tokens, speed, timing, and input/output costs.",
                                    previewWidths: ["w-14", "w-12", "w-16", "w-10"]
                                },
                                {
                                    value: "extra-nerdy",
                                    label: "Extra Nerdy",
                                    description:
                                        "Add regular and reasoning token breakdowns to Stats for Nerds.",
                                    previewWidths: ["w-12", "w-9", "w-14", "w-11", "w-16", "w-10"]
                                }
                            ] as const
                        ).map((option) => {
                            const isSelected = footerMode === option.value

                            return (
                                <label
                                    key={option.value}
                                    className={cn(
                                        "cursor-pointer rounded-[var(--radius-xl)] border-0 bg-muted/20 p-4 transition-all duration-200 hover:bg-muted/40 [&:has(input:focus-visible)]:ring-2 [&:has(input:focus-visible)]:ring-ring",
                                        isSelected
                                            ? "bg-primary/5 ring-1 ring-primary/20"
                                            : "hover:ring-1 hover:ring-border"
                                    )}
                                >
                                    <input
                                        type="radio"
                                        name="assistant-footer-mode"
                                        value={option.value}
                                        checked={isSelected}
                                        onChange={() => setFooterMode(option.value)}
                                        className="sr-only"
                                    />
                                    <div className="flex items-start gap-3">
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-2">
                                                <Label className="cursor-pointer font-medium text-foreground">
                                                    {option.label}
                                                </Label>
                                                {isSelected && (
                                                    <CheckCircle className="ml-auto size-4 shrink-0 text-primary" />
                                                )}
                                            </div>
                                            <p className="mt-1 min-h-10 text-muted-foreground text-xs leading-5">
                                                {option.description}
                                            </p>
                                            <div className="mt-3 flex flex-wrap items-center gap-1.5">
                                                {option.previewWidths.map((width, index) => (
                                                    <div
                                                        key={`${option.value}-${index}`}
                                                        className={cn(
                                                            "h-2 rounded-[var(--radius-sm)] bg-muted",
                                                            width,
                                                            index > 1 && "bg-muted/60"
                                                        )}
                                                    />
                                                ))}
                                            </div>
                                        </div>
                                    </div>
                                </label>
                            )
                        })}
                    </div>
                </div>

                {/* Chat Width Section */}
                <div className="space-y-4">
                    <div>
                        <h3 className="font-semibold text-foreground">Chat Width</h3>
                        <p className="mt-1 text-muted-foreground text-sm">
                            Choose the width of your chat messages
                        </p>
                    </div>

                    <div className="grid max-w-xl grid-cols-2 gap-3">
                        <Card
                            className={cn(
                                "cursor-pointer border-0 bg-muted/20 p-4 transition-all duration-200 hover:bg-muted/40",
                                chatWidthState.chatWidth === "normal"
                                    ? "bg-primary/5 ring-1 ring-primary/20"
                                    : "hover:ring-1 hover:ring-border"
                            )}
                            onClick={() => setChatWidth("normal")}
                        >
                            <div className="flex items-center gap-3">
                                <div className="flex size-8 items-center justify-center rounded-full bg-background">
                                    <Square className="h-4 w-4 text-foreground" />
                                </div>
                                <div className="flex-1">
                                    <div className="flex items-center gap-2">
                                        <Label className="cursor-pointer font-medium text-foreground">
                                            Normal
                                        </Label>
                                        {chatWidthState.chatWidth === "normal" && (
                                            <CheckCircle className="ml-auto size-4 text-primary" />
                                        )}
                                    </div>
                                    <div className="mt-2 flex flex-col gap-1">
                                        <div className="h-2 w-full rounded-sm bg-muted" />
                                        <div className="h-2 w-4/5 rounded-sm bg-muted" />
                                        <div className="h-2 w-full rounded-sm bg-muted/60" />
                                    </div>
                                </div>
                            </div>
                        </Card>

                        <Card
                            className={cn(
                                "cursor-pointer border-0 bg-muted/20 p-4 transition-all duration-200 hover:bg-muted/40",
                                chatWidthState.chatWidth === "wider"
                                    ? "bg-primary/5 ring-1 ring-primary/20"
                                    : "hover:ring-1 hover:ring-border"
                            )}
                            onClick={() => setChatWidth("wider")}
                        >
                            <div className="flex items-center gap-3">
                                <div className="flex size-8 items-center justify-center rounded-full bg-background">
                                    <RectangleHorizontal className="h-4 w-4 text-foreground" />
                                </div>
                                <div className="flex-1">
                                    <div className="flex items-center gap-2">
                                        <Label className="cursor-pointer font-medium text-foreground">
                                            Wider
                                        </Label>
                                        {chatWidthState.chatWidth === "wider" && (
                                            <CheckCircle className="ml-auto size-4 text-primary" />
                                        )}
                                    </div>
                                    <div className="mt-2 flex flex-col gap-1">
                                        <div className="h-2 w-full rounded-sm bg-muted" />
                                        <div className="h-2 w-full rounded-sm bg-muted" />
                                        <div className="h-2 w-5/6 rounded-sm bg-muted/60" />
                                    </div>
                                </div>
                            </div>
                        </Card>
                    </div>
                </div>

                <GlassSettings />

                <InteractionSettings />

                <PandaSettings />

                {/* Themes Section */}
                <div className="space-y-4">
                    <div>
                        <h3 className="font-semibold text-foreground">Themes</h3>
                        <p className="mt-1 text-muted-foreground text-sm">
                            Select and manage your color themes
                        </p>
                    </div>

                    {/* Theme Controls */}
                    <div className="mb-8 flex items-center gap-3">
                        <div className="flex-1">
                            <div className="relative">
                                <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                                <Input
                                    placeholder="Search themes..."
                                    className="bg-muted/20 pl-10 focus:bg-background"
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                />
                            </div>
                        </div>
                        <Button
                            variant="outline"
                            size="icon"
                            onClick={randomizeTheme}
                            disabled={isLoadingThemes || filteredThemes.length === 0}
                            title="Random Theme"
                        >
                            <ShuffleIcon className="h-4 w-4" />
                        </Button>
                        <Button
                            variant="outline"
                            onClick={() => setIsImportDialogOpen(true)}
                            title={
                                canImportTheme
                                    ? "Import Theme"
                                    : `You can save up to ${maxImportedThemes} themes`
                            }
                        >
                            <PlusIcon className="h-4 w-4" />
                            Import Theme
                        </Button>
                    </div>

                    {/* Theme Content */}
                    {isLoadingThemes ? (
                        <ThemeGridSkeleton />
                    ) : (
                        <div className="space-y-8">
                            <div className="space-y-3">
                                <h4 className="font-medium text-muted-foreground text-sm">Core</h4>
                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                    <Card
                                        className={cn(
                                            "group relative overflow-hidden p-0",
                                            isDefaultThemeSelected
                                                ? "bg-primary/5 ring-1 ring-primary/20"
                                                : "hover:ring-1 hover:ring-border"
                                        )}
                                    >
                                        <button
                                            type="button"
                                            className="flex w-full items-center justify-between p-4 pb-0 text-left"
                                            onClick={resetToDefaultTheme}
                                        >
                                            <div className="min-w-0 flex-1">
                                                <div className="mb-3 flex items-center gap-2">
                                                    <h4 className="truncate font-medium text-foreground text-sm">
                                                        Default
                                                    </h4>
                                                    {isDefaultThemeSelected && (
                                                        <CheckCircle className="size-4 flex-shrink-0 text-primary" />
                                                    )}
                                                </div>
                                                <p className="mb-3 text-muted-foreground text-xs">
                                                    Restore the Vercel default palette.
                                                </p>
                                                <div className="-mx-4 flex h-3 overflow-hidden rounded-sm bg-background/50">
                                                    {defaultThemeColors.map((color, index) => (
                                                        <div
                                                            key={index}
                                                            className="flex-1"
                                                            style={{
                                                                backgroundColor: color
                                                            }}
                                                        />
                                                    ))}
                                                </div>
                                            </div>
                                        </button>
                                    </Card>
                                    <Card
                                        className={cn(
                                            "group relative overflow-hidden p-0",
                                            isLegacyGreenThemeSelected
                                                ? "bg-primary/5 ring-1 ring-primary/20"
                                                : "hover:ring-1 hover:ring-border"
                                        )}
                                    >
                                        <button
                                            type="button"
                                            className="flex w-full items-center justify-between p-4 pb-0 text-left"
                                            onClick={selectLegacyGreenTheme}
                                        >
                                            <div className="min-w-0 flex-1">
                                                <div className="mb-3 flex items-center gap-2">
                                                    <h4 className="truncate font-medium text-foreground text-sm">
                                                        SilkChat Legacy
                                                    </h4>
                                                    {isLegacyGreenThemeSelected && (
                                                        <CheckCircle className="size-4 flex-shrink-0 text-primary" />
                                                    )}
                                                </div>
                                                <p className="mb-3 text-muted-foreground text-xs">
                                                    Original green SilkChat palette.
                                                </p>
                                                <div className="-mx-4 flex h-3 overflow-hidden rounded-sm bg-background/50">
                                                    {legacyGreenThemeColors.map((color, index) => (
                                                        <div
                                                            key={index}
                                                            className="flex-1"
                                                            style={{
                                                                backgroundColor: color
                                                            }}
                                                        />
                                                    ))}
                                                </div>
                                            </div>
                                        </button>
                                    </Card>
                                </div>
                            </div>

                            {customThemes.length > 0 && (
                                <div className="space-y-3">
                                    <h4 className="font-medium text-muted-foreground text-sm">
                                        My Themes ({customThemes.length})
                                    </h4>
                                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                        {visibleCustomThemes.map((theme) => (
                                            <ThemeCard
                                                key={theme.url}
                                                theme={theme}
                                                isSelected={selectedThemeUrl === theme.url}
                                                onSelect={handleThemeSelect}
                                                onDelete={handleThemeDelete}
                                                currentMode={resolvedMode}
                                            />
                                        ))}
                                    </div>
                                    {!searchQuery &&
                                        customThemes.length > COLLAPSED_IMPORTED_THEME_COUNT && (
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                onClick={() =>
                                                    setShowAllImportedThemes((value) => !value)
                                                }
                                            >
                                                {showAllImportedThemes ? (
                                                    <ChevronUp className="size-4" />
                                                ) : (
                                                    <ChevronDown className="size-4" />
                                                )}
                                                {showAllImportedThemes
                                                    ? "Show Fewer"
                                                    : `View ${customThemes.length - COLLAPSED_IMPORTED_THEME_COUNT} more`}
                                            </Button>
                                        )}
                                </div>
                            )}

                            <div className="space-y-3">
                                <h4 className="font-medium text-muted-foreground text-sm">
                                    Built-in Themes ({builtInThemes.length})
                                </h4>
                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                    {builtInThemes.map((theme) => (
                                        <ThemeCard
                                            key={theme.url}
                                            theme={theme}
                                            isSelected={selectedThemeUrl === theme.url}
                                            onSelect={handleThemeSelect}
                                            currentMode={resolvedMode}
                                        />
                                    ))}
                                </div>
                            </div>

                            {filteredThemes.length === 0 && searchQuery && (
                                <div className="flex flex-col items-center justify-center py-8 text-center">
                                    <EmptyStateArtwork scene="no-matches" />
                                    <h4 className="mt-4 font-medium text-foreground">
                                        No themes found
                                    </h4>
                                    <p className="mt-1 text-muted-foreground text-sm">
                                        Try adjusting your search query
                                    </p>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Footer */}
                    <div className="flex items-center justify-center gap-1 border-border/50 border-t pt-6 text-muted-foreground text-sm">
                        Get more themes at
                        <a
                            href="https://tweakcn.com"
                            target="_blank"
                            rel="noopener"
                            className="ml-1 inline-flex items-center font-medium text-primary hover:underline"
                        >
                            tweakcn.com
                            <ExternalLinkIcon className="ml-1 size-3" />
                        </a>
                    </div>
                </div>
            </div>
        </SettingsLayout>
    )
}
