import { describe, expect, it, vi } from "vitest"
import {
    readResponseBytesWithinLimit,
    validatePdfBytes
} from "../../convex/lib/pdf_validation_node"
import { createPdf } from "../fixtures/pdf"

describe("server PDF validation", () => {
    it("accepts 30 pages and rejects 31 using the real PDFium parser", async () => {
        const accepted = new Uint8Array(await createPdf(30).arrayBuffer())
        await expect(validatePdfBytes(accepted, "report.pdf")).resolves.toMatchObject({
            pageCount: 30
        })
        const rejected = new Uint8Array(await createPdf(31).arrayBuffer())
        await expect(validatePdfBytes(rejected, "report.pdf")).rejects.toThrow("has 31 pages")
    })

    it("rejects invalid PDFs and can validate a subsequent document", async () => {
        await expect(
            validatePdfBytes(new TextEncoder().encode("not a PDF"), "broken.pdf")
        ).rejects.toThrow("Could not verify the PDF page count")
        await expect(
            validatePdfBytes(new Uint8Array(await createPdf(1).arrayBuffer()), "ok.pdf")
        ).resolves.toMatchObject({ pageCount: 1 })
    })

    it("cancels downloads that exceed the cap even when Content-Length lies", async () => {
        const cancel = vi.fn()
        const stream = new ReadableStream({
            start(controller) {
                controller.enqueue(new Uint8Array(4))
                controller.enqueue(new Uint8Array(4))
            },
            cancel
        })
        await expect(
            readResponseBytesWithinLimit(
                new Response(stream, {
                    headers: { "content-length": "2" }
                }),
                5
            )
        ).rejects.toThrow("File size exceeds")
        expect(cancel).toHaveBeenCalledOnce()
    })
})
