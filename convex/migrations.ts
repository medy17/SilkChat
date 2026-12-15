import { getGeneratedImageFilterFields } from "@/lib/generated-image-filters"
// Migration setup - will be implemented when ready to migrate
import { Migrations } from "@convex-dev/migrations"
import { components, internal } from "./_generated/api.js"
import type { DataModel } from "./_generated/dataModel.js"
import { aggregrateThreadsByFolder } from "./aggregates.js"

export const migrations = new Migrations<DataModel>(components.migrations)

export const backfillUserThreadsAggregatesMigration = migrations.define({
    table: "threads",
    migrateOne: async (ctx, doc) => {
        await aggregrateThreadsByFolder.insertIfDoesNotExist(ctx, doc)
    }
})

export const runAggregateBackfill = migrations.runner([
    internal.migrations.backfillUserThreadsAggregatesMigration
])

export const retireLegacySearchSettingsMigration = migrations.define({
    table: "settings",
    migrateOne: async (ctx, doc) => {
        await ctx.db.patch(doc._id, {
            searchProvider: undefined,
            searchIncludeSourcesByDefault: undefined,
            generalProviders: {
                supermemory: doc.generalProviders?.supermemory
            }
        })
    }
})

export const runLegacySearchSettingsCleanup = migrations.runner([
    internal.migrations.retireLegacySearchSettingsMigration
])

export const backfillGeneratedImageFilterFieldsMigration = migrations.define({
    table: "generatedImages",
    migrateOne: (_ctx, doc) => {
        const fields = getGeneratedImageFilterFields(doc.aspectRatio)
        if (
            doc.aspectRatioBucket === fields.aspectRatioBucket &&
            doc.orientation === fields.orientation
        ) {
            return
        }
        return fields
    }
})

export const runGeneratedImageFilterFieldsBackfill = migrations.runner([
    internal.migrations.backfillGeneratedImageFilterFieldsMigration
])

export const extractSkillVersionInstructionsMigration = migrations.define({
    table: "skillVersions",
    migrateOne: async (ctx, doc) => {
        if (doc.instructions === undefined) return
        const existing = await ctx.db
            .query("skillVersionInstructions")
            .withIndex("byVersionId", (q) => q.eq("versionId", doc._id))
            .first()
        if (!existing) {
            await ctx.db.insert("skillVersionInstructions", {
                versionId: doc._id,
                userId: doc.userId,
                instructions: doc.instructions
            })
        }
        return { instructions: undefined }
    }
})

export const runSkillVersionInstructionsMigration = migrations.runner([
    internal.migrations.extractSkillVersionInstructionsMigration
])
