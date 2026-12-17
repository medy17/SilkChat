import { create } from "zustand"

type ArtifactsPanelStore = {
    isOpen: boolean
    isAvailable: boolean
    desktopSlot: HTMLElement | null
    setOpen: (open: boolean) => void
    toggle: () => void
    setAvailability: (available: boolean) => void
    setDesktopSlot: (element: HTMLElement | null) => void
}

export const useArtifactsPanelStore = create<ArtifactsPanelStore>()((set) => ({
    isOpen: false,
    isAvailable: false,
    desktopSlot: null,
    setOpen: (isOpen) => set({ isOpen }),
    toggle: () => set((state) => ({ isOpen: !state.isOpen })),
    setAvailability: (isAvailable) =>
        set((state) => ({
            isAvailable,
            isOpen: isAvailable ? state.isOpen : false
        })),
    setDesktopSlot: (desktopSlot) => set({ desktopSlot })
}))
