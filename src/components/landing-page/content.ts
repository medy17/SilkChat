import {
    Activity,
    ArrowLeftRight,
    Brain,
    BrainCircuit,
    Bot,
    Bug,
    Code,
    Crown,
    FileText,
    FileUp,
    Globe,
    Image as ImageIcon,
    Key,
    LayersPlus,
    LayoutTemplate,
    ListTree,
    MessageSquare,
    Plus,
    Scroll,
    Sparkles,
    Users,
    VenetianMask
} from "lucide-react"
import type { ComponentType } from "react"

import {
    ClaudeIcon,
    DeepSeekIcon,
    GeminiIcon,
    OpenAIIcon,
    XAIIcon,
    ZAIIcon
} from "@/components/brand-icons"
import { getResponsiveStaticImageProps } from "@/lib/static-image-urls"

export type LandingIcon = ComponentType<{ className?: string }>

export type Provider = {
    name: string
    command: string
    Icon: LandingIcon
}

export type Feature = {
    title: string
    description: string
    Icon: LandingIcon
}

export type UseCase = Feature & {
    items: Array<{ label: string; Icon: LandingIcon }>
}

export type Testimonial = {
    quote: string
    name: string
    role: string
    // This carving's place in the testimonials art sheet.
    artPosition: string
}

export type WorkflowPortrait = { src: string; alt: string; srcSet?: string; sizes?: string }

export type PricingOption = {
    title: string
    price: string
    cadence: string
    cta: string
    featured: boolean
    description: string
    items: Array<{
        label: string
        Icon: LandingIcon
    }>
}

export type GalleryImage = {
    id: string
    // Grid + lightbox source (local asset under /public/gallery).
    img: string
    // Optional larger source for the expanded lightbox. Falls back to `img` when omitted.
    fullImg?: string
    // Natural pixel dimensions. Drive both the masonry tile ratio and the lightbox
    // geometry, so the image never letterboxes regardless of `aspectRatio`'s label.
    width: number
    height: number
    // Short model name shown as the badge on the tile.
    label: string
    // Metadata mirrored from the real Library expanded view.
    prompt: string
    model: string
    aspectRatio: string
    resolution: string
    createdAt: string
}

export const galleryImages: GalleryImage[] = [
    {
        id: "gallery-1",
        img: "/gallery/opt/bioluminescent_jellyfin.webp",
        fullImg: "/gallery/opt/bioluminescent_jellyfin-full.webp",
        width: 1536,
        height: 2048,
        label: "GPT Image 2",
        prompt: "A bioluminescent jellyfish drifting through a midnight ocean, volumetric god rays, hyper-detailed, cinematic, 8k",
        model: "GPT Image 2",
        aspectRatio: "3:4",
        resolution: "2K",
        createdAt: "2026-06-14T09:24:00.000Z"
    },
    {
        id: "gallery-2",
        img: "/gallery/opt/cozy_nook.webp",
        fullImg: "/gallery/opt/cozy_nook-full.webp",
        width: 1184,
        height: 864,
        label: "Nano Banana",
        prompt: "Cozy reading nook in a sunlit Scandinavian apartment, soft morning light, photorealistic, 35mm",
        model: "Nano Banana",
        aspectRatio: "4:3",
        resolution: "1K",
        createdAt: "2026-06-13T17:02:00.000Z"
    },
    {
        id: "gallery-3",
        img: "/gallery/opt/portrait_wanderer.webp",
        fullImg: "/gallery/opt/portrait_wanderer-full.webp",
        width: 1728,
        height: 2304,
        label: "Seedream",
        prompt: "Portrait of a wanderer in an iridescent cloak, cinematic rim lighting, seamless studio backdrop",
        model: "Seedream 4.5",
        aspectRatio: "3:4",
        resolution: "2K",
        createdAt: "2026-06-12T11:48:00.000Z"
    },
    {
        id: "gallery-4",
        img: "/gallery/opt/isometric_miniature.webp",
        fullImg: "/gallery/opt/isometric_miniature-full.webp",
        width: 1024,
        height: 1024,
        label: "Nano Banana Pro",
        prompt: "Isometric miniature island with a tiny lighthouse, clay render, soft pastel palette, studio lighting",
        model: "Nano Banana Pro",
        aspectRatio: "1:1",
        resolution: "1K",
        createdAt: "2026-06-11T20:15:00.000Z"
    },
    // Trimmed: the SilkScreen scene lays out six prints.
    // {
    //     id: "gallery-5",
    //     img: "/gallery/opt/city_skyline.webp",
    //     fullImg: "/gallery/opt/city_skyline-full.webp",
    //     width: 2048,
    //     height: 1152,
    //     label: "GPT Image 2",
    //     prompt: "Retro-futurist city skyline at dusk, neon reflections on rain-slick streets, anamorphic lens flare",
    //     model: "GPT Image 2",
    //     aspectRatio: "16:9",
    //     resolution: "2K",
    //     createdAt: "2026-06-10T08:37:00.000Z"
    // },
    // Trimmed: the SilkScreen scene lays out six prints.
    // {
    //     id: "gallery-6",
    //     img: "/gallery/opt/macro_web.webp",
    //     fullImg: "/gallery/opt/macro_web-full.webp",
    //     width: 1200,
    //     height: 896,
    //     label: "FLUX",
    //     prompt: "Macro shot of a dew-covered spiderweb at dawn, shallow depth of field, prismatic refraction",
    //     model: "FLUX 1.1 Pro",
    //     aspectRatio: "4:3",
    //     resolution: "1K",
    //     createdAt: "2026-06-09T14:53:00.000Z"
    // },
    {
        id: "gallery-7",
        img: "/gallery/opt/surreal_floating.webp",
        fullImg: "/gallery/opt/surreal_floating-full.webp",
        width: 2400,
        height: 1792,
        label: "Nano Banana 2",
        prompt: "Surreal floating mountains above a sea of clouds, matte painting, golden hour, epic scale",
        model: "Nano Banana 2",
        aspectRatio: "4:3",
        resolution: "2K",
        createdAt: "2026-06-08T19:09:00.000Z"
    },
    {
        id: "gallery-8",
        img: "/gallery/opt/painted_fox.webp",
        fullImg: "/gallery/opt/painted_fox-full.webp",
        width: 1024,
        height: 1024,
        label: "Nano Banana 2",
        prompt: "Hand-painted watercolor fox curled in autumn leaves, soft edges, warm tones, paper texture",
        model: "Nano Banana 2",
        aspectRatio: "1:1",
        resolution: "1K",
        createdAt: "2026-06-07T07:41:00.000Z"
    }
]

export const providers: Provider[] = [
    { name: "OpenAI", command: "GPT 6.3 Astra", Icon: OpenAIIcon },
    { name: "Claude", command: "Fable 5.2", Icon: ClaudeIcon },
    { name: "Gemini", command: "4 Carbon", Icon: GeminiIcon },
    { name: "xAI", command: "Grok 4.7", Icon: XAIIcon },
    { name: "DeepSeek", command: "V4.1 Flash", Icon: DeepSeekIcon },
    { name: "Z.ai", command: "GLM 5.4", Icon: ZAIIcon }
]

export const features: Feature[] = [
    {
        title: "Multi-Model Mastery",
        description:
            "Switch between GPT 6.3 Astra, Claude Fable 5.2, Gemini 4 Carbon, and dozens more instantly.",
        Icon: BrainCircuit
    },
    {
        title: "Real-Time Web Search",
        description: "Ground chats with current web results for accurate, up-to-date answers.",
        Icon: Globe
    },
    {
        title: "Stunning Image Generation",
        description:
            "Create and manage images in Library View using Nano Banana, Seedream, FLUX, and more.",
        Icon: ImageIcon
    },
    {
        title: "Smart Artifacts",
        description: "Preview code and documents on the fly without switching tabs.",
        Icon: FileText
    },
    {
        title: "Universal Import",
        description:
            "Bring existing conversations from ChatGPT, Claude, T3, and other platforms into SilkChat.",
        Icon: FileUp
    },
    {
        title: "Custom Personas",
        description:
            "Craft tailored AI personalities with unique prompts and context for specific workflows.",
        Icon: Users
    }
]

// The workflow scenes and the footer tile share one download per portrait.
const workflowPortrait = (src: string, alt: string) => ({
    ...getResponsiveStaticImageProps({
        src,
        sourceWidth: 800,
        sizes: "(max-width: 48rem) min(34.67svh, 17.34rem), min(46.67svh, 26.67rem)"
    }),
    alt
})

// In the order of `useCases`.
export const workflowPortraits: WorkflowPortrait[] = [
    workflowPortrait(
        "/hero/bust-cube.webp",
        "An upward-looking marble head holding a puzzle cube."
    ),
    workflowPortrait(
        "/hero/bust-ribbon.webp",
        "A marble ribbon looping out of a serene head with closed eyes."
    ),
    workflowPortrait("/hero/bust-prism.webp", "A cracked prism nestled in a bowed marble head."),
    workflowPortrait(
        "/hero/bust-castle.webp",
        "A miniature castle rising from a smiling marble head."
    )
]

export const useCases: UseCase[] = [
    {
        title: "Developers",
        description:
            "“This works on the first click and breaks on the second. Can you help me trace it?”",
        Icon: Code,
        items: [
            { label: "Code Refactoring", Icon: Code },
            { label: "Live UI Previews", Icon: LayoutTemplate },
            { label: "Complex Debugging", Icon: Bug }
        ]
    },
    {
        title: "Creators",
        description:
            "“I’m designing an album cover. What would a Möbius strip look like carved out of marble?”",
        Icon: Sparkles,
        items: [
            { label: "4K Image Generation", Icon: ImageIcon },
            { label: "Ideation and Outlining", Icon: ListTree },
            { label: "Creative Feedback", Icon: MessageSquare }
        ]
    },
    {
        title: "Researchers",
        description:
            "“These papers cite the same study but reach opposite conclusions. Where do they disagree?”",
        Icon: FileText,
        items: [
            { label: "Live Web Grounding", Icon: Globe },
            { label: "Document Analysis", Icon: FileText },
            { label: "Source Summarization", Icon: Scroll }
        ]
    },
    {
        title: "Roleplayers",
        description:
            "“You’re the last guard at the castle gate. I’ve been missing for a hundred years. Why do you recognize me?”",
        Icon: VenetianMask,
        items: [
            { label: "Deep Character Prompts", Icon: VenetianMask },
            { label: "Consistent Persona Voice", Icon: MessageSquare },
            { label: "Unfiltered Model Choices", Icon: ArrowLeftRight }
        ]
    }
]

export const pricingOptions: PricingOption[] = [
    {
        title: "Free",
        price: "$0",
        cadence: "forever",
        cta: "Start Free",
        featured: false,
        description: "Try the app with zero commitment.",
        items: [
            { label: "Small limits for basic usage", Icon: Bot },
            { label: "Chat, file uploads, and light reasoning", Icon: MessageSquare },
            { label: "Personas", Icon: VenetianMask },
            { label: "Upgrade for more intelligent models", Icon: Crown }
        ]
    },
    {
        title: "Pro",
        price: "$8.99",
        cadence: "/month",
        cta: "Get Pro",
        featured: true,
        description: "World-class model variety with generous usage limits.",
        items: [
            { label: "Everything in Free, plus:", Icon: Plus },
            { label: "25x more usage limits", Icon: Activity },
            { label: "40+ models including Opus and 6.2 Sol", Icon: Crown },
            { label: "High Reasoning for more complex tasks", Icon: Brain },
            { label: "Premium image generation in SilkScreen", Icon: ImageIcon },
            { label: "Concurrent image generations", Icon: LayersPlus },
            { label: "10x longer context for lengthy chats", Icon: Scroll },
            { label: "Use BYOK for unlimited usage", Icon: Key }
        ]
    }
]

export const testimonials: Testimonial[] = [
    {
        quote: "Going from maintaining two $20 subscriptions to a single $8.99 plan made an AI sub feel so much more worth it.",
        name: "Haytham A.",
        artPosition: "left top",
        role: "QA Engineer"
    },
    {
        quote: "The artifacts feature is kinda neat. Being able to mock components directly in a chat and see them render live is incredible.",
        name: "Priya S.",
        artPosition: "center top",
        role: "UX Designer"
    },
    {
        quote: "SilkChat made me feel insulted when other AI apps didn't offer BYOK. Spoils you proper.",
        name: "Hubert B.",
        artPosition: "right top",
        role: "Security Consultant"
    },
    {
        quote: "Actually crazy to have Claude, GPT, and Gemini in one app.",
        name: "Nadia K.",
        artPosition: "left bottom",
        role: "Research Lead"
    },
    {
        quote: "No clue why more apps don't have an import feature. Super handy and made me feel at home on day one.",
        name: "Owen L.",
        artPosition: "center bottom",
        role: "Product Engineer"
    },
    {
        quote: "Search, images, files, and personas in one thread is exactly how AI tooling should feel.",
        name: "Mary L.",
        artPosition: "right bottom",
        role: "Creative Director"
    }
]
