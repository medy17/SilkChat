import { AnimatedCollapsible } from "@/components/ui/animated-collapsible"
import { Card } from "@/components/ui/card"
import { cn } from "@/lib/utils"
import { ChevronDown } from "lucide-react"
import { type ReactNode, useState } from "react"

export type SettingsFaqItem = { id: string; question: string; answer: ReactNode }

// Questions as list rows, like Skills' library: one line each, the answer opens underneath.
// One answer is open at a time.
export function SettingsFaq({ items }: { items: SettingsFaqItem[] }) {
    const [openId, setOpenId] = useState<string | null>(null)

    return (
        <Card className="gap-0 overflow-hidden py-0 shadow-none">
            <ul>
                {items.map(({ id, question, answer }) => {
                    const open = openId === id
                    const panelId = `faq-${id}`
                    return (
                        <li key={id} className="border-t first:border-t-0">
                            <button
                                type="button"
                                aria-expanded={open}
                                aria-controls={panelId}
                                onClick={() => setOpenId(open ? null : id)}
                                className="flex w-full items-center gap-3 px-4 py-3 text-left outline-none transition-colors hover:bg-muted/40 focus-visible:bg-muted/40"
                            >
                                <span className="min-w-0 flex-1 font-medium text-sm leading-5">
                                    {question}
                                </span>
                                <ChevronDown
                                    aria-hidden="true"
                                    className={cn(
                                        "size-4 shrink-0 text-muted-foreground transition-transform",
                                        open && "rotate-180"
                                    )}
                                />
                            </button>
                            <AnimatedCollapsible open={open}>
                                <div
                                    id={panelId}
                                    inert={!open}
                                    className="max-w-2xl px-4 pt-1 pb-4 text-muted-foreground text-sm"
                                >
                                    {answer}
                                </div>
                            </AnimatedCollapsible>
                        </li>
                    )
                })}
            </ul>
        </Card>
    )
}
