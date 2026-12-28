const isMac = navigator.userAgent.includes("Macintosh")

export const COMPUTER = isMac ? "Mac" : "PC"
export const TRAY = isMac ? "menu bar" : "system tray"
