// The Worker copies an imported conversation's attachments into R2. Convex only signs the request
// and records the result.
export type AttachmentImportRequest = {
    purpose: "import-attachment"
    url: string
    filename: string
    keyPrefix: string
}

export type ImportedAttachment = { key: string; fileName: string; fileType: string }

/** This attachment can't be imported. Any other failure means the Worker itself needs fixing. */
export const ATTACHMENT_REJECTED_STATUS = 422

export const parseAttachmentImportRequest = (body: string): AttachmentImportRequest | null => {
    try {
        const { purpose, url, filename, keyPrefix } = JSON.parse(body)
        if (
            purpose !== "import-attachment" ||
            typeof filename !== "string" ||
            typeof keyPrefix !== "string" ||
            !/^attachments\/[^/]+\/[^/]+-$/.test(keyPrefix) ||
            !["http:", "https:"].includes(new URL(url).protocol)
        )
            return null
        return { purpose, url, filename, keyPrefix }
    } catch {
        return null
    }
}
