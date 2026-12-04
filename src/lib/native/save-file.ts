const blobToBase64 = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onerror = () => reject(reader.error)
        reader.onload = () => {
            const result = String(reader.result)
            resolve(result.slice(result.indexOf(",") + 1))
        }
        reader.readAsDataURL(blob)
    })

/**
 * Android WebView ignores `<a download>`, so the app writes the file to its cache and opens
 * the share sheet, where "Save to device", Drive and other apps are offered.
 */
export const saveBlobNatively = async (blob: Blob, fileName: string) => {
    const [{ Directory, Filesystem }, { Share }] = await Promise.all([
        import("@capacitor/filesystem"),
        import("@capacitor/share")
    ])
    const safeName = fileName.replace(/[\\/:*?"<>|]+/g, "_") || "download"
    const { uri } = await Filesystem.writeFile({
        path: `shared/${safeName}`,
        data: await blobToBase64(blob),
        directory: Directory.Cache,
        recursive: true
    })
    try {
        await Share.share({ title: safeName, files: [uri] })
    } catch (error) {
        // Dismissing the share sheet rejects; that's not a failure.
        if (!/cancel/i.test(error instanceof Error ? error.message : String(error))) throw error
    }
}
