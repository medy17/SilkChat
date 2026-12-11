import { BlurText } from "@/components/blur-text"
import { InstagramIcon } from "@/components/brand-icons"
import { cn } from "@/lib/utils"
import type { ReactNode } from "react"

const FEATURES = [
    {
        title: "Every Major Model",
        body: "Chat with models from OpenAI, Anthropic, Google, and more in one place, and compare their answers to the same question."
    },
    {
        title: "Switch Mid-Conversation",
        body: "Change models partway through a thread. Your history, attachments, and characters carry over."
    },
    {
        title: "Personas",
        body: "Reusable characters with their own instructions, openings, and knowledge — from a vampire lord to a code reviewer."
    },
    {
        title: "SilkScreen",
        body: "Image generation with resolution and variant control, organized in a library built for generating in bulk."
    },
    {
        title: "Threads That Behave like Documents",
        body: "Branch a conversation at any message, share it, or export and import whole threads."
    },
    {
        title: "Files and PDFs",
        body: "Attach documents and images to a conversation and work over them with models that support it."
    },
    {
        title: "Bring your own keys — or models",
        body: "Connect your own API keys, including OpenRouter, or add custom models and endpoints alongside the built-in catalog."
    },
    {
        title: "Web Search",
        body: "Let a model search the web when a question needs current information."
    },
    {
        title: "Memory Across Conversations",
        body: "Memory helps SilkChat pick up where you left off. Turn it on or off whenever you send a message."
    },
    {
        title: "Reasoning Control",
        body: "Set how hard a model thinks per message, on models that support adjustable reasoning effort."
    }
]

const PRINCIPLES = [
    {
        title: "Private by Default",
        body: "Persona chats stay private — never in a public gallery, never used to train models."
    },
    {
        title: "No Model Lock-In",
        body: "Switch models mid-conversation and keep your characters and history."
    },
    {
        title: "Streams That Survive",
        body: "A response keeps generating through a refresh, a dropped connection, or a second device."
    },
    {
        title: "Speed Is a Feature",
        body: "Aggressive caching and optimistic updates keep it fast, even on a slow connection."
    },
    {
        title: "Independently Built",
        body: "No company, just a developer. Feedback reaches the person who can act on it."
    }
]

const BET =
    "The models will keep changing. What you build around them — your conversations, characters, and files — shouldn't have to."

// The text of the public About page. Settings shows it compact, as one of its sub-pages.
export function AboutContent({ compact = false }: { compact?: boolean }) {
    return (
        <div className={cn(compact && "space-y-8")}>
            <AboutRow title="What It Is" compact={compact} gapClassName="gap-y-5">
                <div
                    className={cn(
                        "max-w-2xl",
                        compact
                            ? "space-y-4 text-muted-foreground text-sm"
                            : "space-y-6 text-foreground/90 text-lg leading-relaxed"
                    )}
                >
                    <p>
                        A new model lands every few weeks, each behind its own subscription and its
                        own app. You end up paying for several, copying prompts between them, and
                        starting over every time you want to compare answers.
                    </p>
                    <p>
                        SilkChat puts the major models in one place, under one subscription. Chat
                        with any of them, compare answers side by side, generate images, and switch
                        models mid-conversation without losing your place.
                    </p>
                </div>
            </AboutRow>

            {compact ? (
                <p className="max-w-2xl font-medium text-foreground text-xl leading-snug tracking-tight">
                    {BET}
                </p>
            ) : (
                // Full-bleed statement, blur-focuses in on scroll
                <div className="border-border border-t py-20 md:py-32">
                    <BlurText
                        text={BET}
                        animateBy="words"
                        direction="top"
                        delay={90}
                        stepDuration={0.4}
                        className="max-w-4xl font-medium text-3xl text-foreground leading-[1.15] tracking-tight md:text-5xl"
                    />
                </div>
            )}

            <AboutRow title="Everything Inside" compact={compact}>
                <div className={cn("flex max-w-2xl flex-wrap", compact ? "gap-2" : "gap-2.5")}>
                    {FEATURES.map((feature) => (
                        <span
                            key={feature.title}
                            className={cn(
                                "rounded-full text-foreground",
                                compact
                                    ? "bg-muted px-3 py-1 text-xs"
                                    : "border border-border px-4 py-2 text-sm"
                            )}
                        >
                            {feature.title}
                        </span>
                    ))}
                </div>
            </AboutRow>

            <AboutRow title="What I Stand For" compact={compact} gapClassName="gap-y-8">
                <div
                    className={cn(
                        "grid max-w-2xl grid-cols-1 sm:grid-cols-2",
                        compact ? "gap-x-8 gap-y-4" : "gap-x-10 gap-y-8"
                    )}
                >
                    {PRINCIPLES.map((principle) => (
                        <div key={principle.title}>
                            <p
                                className={cn(
                                    "text-foreground",
                                    compact ? "mb-0.5 font-medium text-sm" : "mb-1.5 font-semibold"
                                )}
                            >
                                {principle.title}
                            </p>
                            <p
                                className={cn(
                                    "text-muted-foreground text-sm",
                                    !compact && "leading-relaxed"
                                )}
                            >
                                {principle.body}
                            </p>
                        </div>
                    ))}
                </div>
            </AboutRow>

            <AboutRow title="The Maker" compact={compact}>
                <div
                    className={cn(
                        "flex max-w-2xl",
                        compact
                            ? "items-center gap-4"
                            : "flex-col gap-6 sm:flex-row sm:items-center sm:gap-8"
                    )}
                >
                    <img
                        src="/authors/ahmed-arat.webp"
                        alt="Ahmed Arat"
                        className={cn(
                            "shrink-0 object-cover",
                            compact ? "size-14 rounded-xl" : "h-20 w-20 rounded-2xl"
                        )}
                    />
                    <div className={compact ? "space-y-2" : "space-y-4"}>
                        <p
                            className={
                                compact
                                    ? "text-muted-foreground text-sm"
                                    : "text-foreground/90 text-lg leading-relaxed"
                            }
                        >
                            SilkChat is built by me, Ahmed. I read your feedback, I fix bugs (or
                            create them 😅), and I decide what gets built next. I'll always be here
                            to... add one more feature. Just one more, I promise.
                        </p>
                        <a
                            href="https://instagram.com/_medy__"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-muted-foreground text-sm transition-colors hover:text-foreground"
                        >
                            <InstagramIcon className="size-4" />
                            <span>Instagram</span>
                        </a>
                    </div>
                </div>
            </AboutRow>
        </div>
    )
}

// On the page: label column + content column. Compact: a heading over its content.
function AboutRow({
    title,
    compact,
    gapClassName = "gap-y-6",
    children
}: {
    title: string
    compact: boolean
    gapClassName?: string
    children: ReactNode
}) {
    if (compact) {
        return (
            <section className="space-y-3">
                <h4 className="font-semibold text-foreground text-sm">{title}</h4>
                {children}
            </section>
        )
    }
    return (
        <div
            className={cn(
                "grid gap-x-12 border-border border-t py-14 md:grid-cols-[200px_1fr] md:py-20",
                gapClassName
            )}
        >
            <h2 className="font-medium text-muted-foreground text-sm uppercase tracking-[0.2em] md:pt-2">
                {title}
            </h2>
            {children}
        </div>
    )
}
