import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter } from "@/components/ui/card"
import { Dialog, DialogContent } from "@/components/ui/dialog"
import { useRef, type ReactNode } from "react"

export function NoticeDialog({
    children,
    primary,
    secondary,
    pending,
    error,
    onAcknowledge
}: {
    children: ReactNode
    primary: string
    secondary?: string
    pending: boolean
    error: boolean
    onAcknowledge: (secondary: boolean) => void
}) {
    const primaryRef = useRef<HTMLButtonElement>(null)
    return (
        <Dialog open>
            <DialogContent
                className="w-[95vw] border-0 bg-transparent p-0 shadow-none sm:w-full sm:max-w-2xl"
                showCloseButton={false}
                onOpenAutoFocus={() => primaryRef.current?.focus()}
                onEscapeKeyDown={(event) => event.preventDefault()}
                onInteractOutside={(event) => event.preventDefault()}
            >
                <Card className="inset-shadow-sm max-h-[90dvh] w-full gap-0 overflow-hidden border-2 bg-card pt-3 pb-5">
                    <CardContent className="flex min-h-0 flex-col items-center overflow-y-auto px-4 py-6 text-center sm:px-6 sm:py-8">
                        {children}
                        {error && (
                            <p role="alert" className="mt-3 text-destructive text-sm">
                                Could not save your acknowledgement. Please try again.
                            </p>
                        )}
                    </CardContent>
                    <CardFooter className="flex shrink-0 flex-col-reverse items-stretch gap-2 border-t-2 px-4 pt-4 sm:flex-row sm:justify-end sm:px-6">
                        {secondary && (
                            <Button
                                className="sm:mr-auto"
                                variant="secondary"
                                disabled={pending}
                                onClick={() => onAcknowledge(true)}
                            >
                                {secondary}
                            </Button>
                        )}
                        <Button
                            ref={primaryRef}
                            disabled={pending}
                            onClick={() => onAcknowledge(false)}
                        >
                            {pending ? "Saving..." : primary}
                        </Button>
                    </CardFooter>
                </Card>
            </DialogContent>
        </Dialog>
    )
}
