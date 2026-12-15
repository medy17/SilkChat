import { convexTest } from "convex-test"
import { describe, expect, it } from "vitest"
import { api, internal } from "../../convex/_generated/api"
import { readThreadSkills, snapshotThreadSkills } from "../../convex/lib/thread_skills"
import schema from "../../convex/schema"

const modules = import.meta.glob("../../convex/**/*.ts")

const createInstallArgs = (overrides: Record<string, unknown> = {}) => ({
    userId: "user-1",
    slug: "pdf",
    hash: "hash-v1",
    description: "Work with PDF files.",
    instructions: "# PDF\n\nLong SKILL.md instructions.",
    instructionTokens: 120,
    files: [{ path: "SKILL.md", sizeBytes: 40, text: true }],
    runsCode: false,
    sizeBytes: 40,
    source: { kind: "upload" as const, fileName: "pdf.zip" },
    ...overrides
})

describe("skills storage and thread skill listing", () => {
    it("stores SKILL.md instructions separately from skillVersions and cleans them up on removal", async () => {
        const t = convexTest(schema, modules)
        const user = t.withIdentity({ subject: "user-1" })

        await t.mutation(internal.skills.commitInstall, createInstallArgs())

        const [versions, instructionRows] = await t.run(async (ctx) => [
            await ctx.db.query("skillVersions").collect(),
            await ctx.db.query("skillVersionInstructions").collect()
        ])
        expect(versions).toHaveLength(1)
        expect(versions[0].instructions).toBeUndefined()
        expect(instructionRows).toHaveLength(1)
        expect(instructionRows[0].instructions).toBe("# PDF\n\nLong SKILL.md instructions.")

        const library = await user.query(api.skills.listMySkills, {})
        expect(library).toHaveLength(1)
        expect(library[0].slug).toBe("pdf")

        const loadedInstructions = await user.query(api.skills.getMySkillInstructions, {
            skillId: library[0]._id
        })
        expect(loadedInstructions).toBe("# PDF\n\nLong SKILL.md instructions.")

        await user.mutation(api.skills.removeMySkill, { skillId: library[0]._id })
        const remainingInstructions = await t.run((ctx) =>
            ctx.db.query("skillVersionInstructions").collect()
        )
        expect(remainingInstructions).toHaveLength(0)
    })

    it("falls back to legacy inline skillVersions.instructions when no split row exists", async () => {
        const t = convexTest(schema, modules)
        const user = t.withIdentity({ subject: "user-1" })

        const { skillId, threadId } = await t.run(async (ctx) => {
            const versionId = await ctx.db.insert("skillVersions", {
                userId: "user-1",
                slug: "legacy",
                hash: "legacy-hash",
                description: "Legacy skill.",
                instructions: "Inline SKILL.md body",
                instructionTokens: 10,
                files: [{ path: "SKILL.md", sizeBytes: 20, text: true }],
                runsCode: false,
                sizeBytes: 20,
                source: { kind: "upload", fileName: "legacy.zip" },
                createdAt: 1
            })
            const skillId = await ctx.db.insert("skills", {
                userId: "user-1",
                slug: "legacy",
                currentVersionId: versionId,
                enabled: true,
                createdAt: 1,
                updatedAt: 1
            })
            const threadId = await ctx.db.insert("threads", {
                authorId: "user-1",
                title: "Chat",
                createdAt: 1,
                updatedAt: 1
            })
            await snapshotThreadSkills(ctx, { threadId, userId: "user-1", versionIds: [versionId] })
            return { skillId, threadId }
        })

        expect(await user.query(api.skills.getMySkillInstructions, { skillId })).toBe(
            "Inline SKILL.md body"
        )
        const chatSkills = await t.run((ctx) => readThreadSkills(ctx, threadId))
        expect(chatSkills.map((skill) => [skill.slug, skill.instructions])).toEqual([
            ["legacy", "Inline SKILL.md body"]
        ])
    })

    it("lists owned thread skills without reading threads or skillVersions and hides removed skills immediately", async () => {
        const t = convexTest(schema, modules)
        const owner = t.withIdentity({ subject: "user-1" })
        const other = t.withIdentity({ subject: "user-2" })

        await t.mutation(internal.skills.commitInstall, createInstallArgs({ slug: "beta" }))
        await t.mutation(
            internal.skills.commitInstall,
            createInstallArgs({ slug: "alpha", hash: "hash-a1" })
        )

        const { threadId, alphaSkillId } = await t.run(async (ctx) => {
            const versions = await ctx.db.query("skillVersions").collect()
            const alphaSkill = await ctx.db
                .query("skills")
                .withIndex("byUserSlug", (q) => q.eq("userId", "user-1").eq("slug", "alpha"))
                .first()
            const threadId = await ctx.db.insert("threads", {
                authorId: "user-1",
                title: "Chat",
                createdAt: 1,
                updatedAt: 1
            })
            await snapshotThreadSkills(ctx, {
                threadId,
                userId: "user-1",
                versionIds: versions.map((v) => v._id)
            })
            return { threadId, alphaSkillId: alphaSkill!._id }
        })

        expect(await owner.query(api.skills.listThreadSkills, { threadId })).toEqual([
            "alpha",
            "beta"
        ])
        expect(await other.query(api.skills.listThreadSkills, { threadId })).toEqual([])

        // Even if threadSkills links remain while async purge runs, removing the skill
        // immediately removes it from listThreadSkills.
        await t.run(async (ctx) => {
            await ctx.db.delete(alphaSkillId)
        })
        expect(await owner.query(api.skills.listThreadSkills, { threadId })).toEqual(["beta"])
    })
})
