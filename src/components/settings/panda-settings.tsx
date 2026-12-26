import { SettingsSkeleton, SkeletonCardRow } from "@/components/settings/settings-skeletons"
import { Card } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { api } from "@/convex/_generated/api"
import { useSession } from "@/hooks/auth-hooks"
import { useConvexMutation, useConvexQuery } from "@convex-dev/react-query"
import { useState } from "react"
import { toast } from "sonner"

// Look & Feel's Panda section: whether the new chat panda marks the heavier days.
export function PandaSettings() {
    const session = useSession()
    const userSettings = useConvexQuery(
        api.settings.getUserSettings,
        session.user?.id ? {} : "skip"
    )
    const updateSettings = useConvexMutation(api.settings.updateUserSettingsPartial)
    const [isUpdating, setIsUpdating] = useState(false)

    const handleToggle = async (checked: boolean) => {
        setIsUpdating(true)
        try {
            await updateSettings({ showCommemorativeDays: checked })
            toast.success(
                checked ? "Commemorative days turned on" : "Commemorative days turned off"
            )
        } catch (error) {
            console.error("Failed to update commemorative days:", error)
            toast.error("Failed to update commemorative days")
        } finally {
            setIsUpdating(false)
        }
    }

    return (
        <div className="space-y-4">
            <div>
                <h3 className="font-semibold text-foreground">Panda</h3>
                <p className="mt-1 text-muted-foreground text-sm">
                    Choose which days the panda marks in a new chat.
                </p>
            </div>

            {userSettings ? (
                <Card className="p-4">
                    <div className="flex items-start justify-between gap-4">
                        <div className="space-y-1.5">
                            <Label htmlFor="commemorative-days" className="text-base">
                                Commemorative Days
                            </Label>
                            <p
                                id="commemorative-days-description"
                                className="text-muted-foreground text-sm"
                            >
                                Let the panda mark days of remembrance and social causes.
                            </p>
                        </div>
                        <Switch
                            id="commemorative-days"
                            checked={userSettings.showCommemorativeDays !== false}
                            onCheckedChange={handleToggle}
                            disabled={isUpdating}
                            aria-describedby="commemorative-days-description"
                        />
                    </div>
                </Card>
            ) : (
                <SettingsSkeleton label="Loading panda settings">
                    <SkeletonCardRow leading="none" trailing="switch" />
                </SettingsSkeleton>
            )}
        </div>
    )
}
