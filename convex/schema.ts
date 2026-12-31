import { defineSchema, defineTable } from "convex/server"
import { v } from "convex/values"
import { UserAccess } from "./schema/access"
import { AccountActivity } from "./schema/account_activity"
import {
    AccountDeletionJob,
    BillingSubscriptionLink,
    IdentitySuppression
} from "./schema/account_deletion"
import { AccountExportJob } from "./schema/account_export"
import { LemonSqueezySubscription, LemonSqueezyWebhookEvent } from "./schema/billing"
import { PrototypeCreditReservation } from "./schema/credit_reservations"
import {
    PrototypeCreditAccount,
    PrototypeCreditEvent,
    PrototypeToolCallReservation
} from "./schema/credits"
import { Project } from "./schema/folders"
import { GeneratedImage } from "./schema/generated_image"
import { GeneratedImageFacets } from "./schema/generated_image_facets"
import { ImageGenerationJob } from "./schema/image_generation_job"
import { ImportJob, ImportJobSource, ImportJobThread } from "./schema/import_job"
import { Message } from "./schema/message"
import {
    ModelProviderMetadata,
    SharedModelMetadataSnapshot
} from "./schema/model_provider_metadata"
import {
    ModerationAppeal,
    ModerationCase,
    ModerationCaseUpdate,
    ModerationEscalation,
    ModerationIdentityBlock
} from "./schema/moderation"
import { Computer } from "./schema/computer"
import { ComputerKey } from "./schema/computer_key"
import { ThreadPersonaSnapshot, UserPersona } from "./schema/persona"
import { UserSettings } from "./schema/settings"
import { Skill, SkillVersion, SkillVersionInstructions, ThreadSkill } from "./schema/skill"
import { ResumableStream, StreamDelta } from "./schema/streams"
import { SharedThread, Thread } from "./schema/thread"
import { UsageEvent } from "./schema/usage"
import { UsageResetGrant, UsageResetRedemption } from "./schema/usage_resets"
import { VisualSearchRun } from "./schema/visuals"

export {
    Thread,
    Message,
    ModelProviderMetadata,
    SharedThread,
    UsageEvent,
    IdentitySuppression,
    BillingSubscriptionLink,
    AccountDeletionJob,
    PrototypeCreditAccount,
    PrototypeCreditReservation,
    PrototypeCreditEvent,
    PrototypeToolCallReservation,
    UserSettings,
    Project,
    UserPersona,
    ThreadPersonaSnapshot,
    ImportJob,
    ImportJobSource,
    ImportJobThread,
    GeneratedImage,
    GeneratedImageFacets,
    ImageGenerationJob,
    Computer,
    ComputerKey,
    UserAccess,
    LemonSqueezySubscription,
    LemonSqueezyWebhookEvent,
    AccountActivity
}

export default defineSchema({
    session: defineTable({
        expiresAt: v.number(),
        token: v.string(),
        createdAt: v.number(),
        updatedAt: v.number(),
        ipAddress: v.optional(v.union(v.null(), v.string())),
        userAgent: v.optional(v.union(v.null(), v.string())),
        userId: v.string()
    })
        .index("expiresAt", ["expiresAt"])
        .index("expiresAt_userId", ["expiresAt", "userId"])
        .index("token", ["token"])
        .index("userId", ["userId"])
        .index("byUserIdAndExpiresAt", ["userId", "expiresAt"]),
    account: defineTable({
        accountId: v.string(),
        providerId: v.string(),
        userId: v.string(),
        accessToken: v.optional(v.union(v.null(), v.string())),
        refreshToken: v.optional(v.union(v.null(), v.string())),
        idToken: v.optional(v.union(v.null(), v.string())),
        accessTokenExpiresAt: v.optional(v.union(v.null(), v.number())),
        refreshTokenExpiresAt: v.optional(v.union(v.null(), v.number())),
        scope: v.optional(v.union(v.null(), v.string())),
        password: v.optional(v.union(v.null(), v.string())),
        createdAt: v.number(),
        updatedAt: v.number()
    })
        .index("accountId", ["accountId"])
        .index("accountId_providerId", ["accountId", "providerId"])
        .index("providerId_userId", ["providerId", "userId"])
        .index("userId", ["userId"]),
    verification: defineTable({
        identifier: v.string(),
        value: v.string(),
        expiresAt: v.number(),
        createdAt: v.number(),
        updatedAt: v.number()
    })
        .index("expiresAt", ["expiresAt"])
        .index("identifier", ["identifier"]),
    twoFactor: defineTable({
        secret: v.string(),
        backupCodes: v.string(),
        userId: v.string(),
        verified: v.optional(v.union(v.null(), v.boolean()))
    }).index("userId", ["userId"]),
    oauthApplication: defineTable({
        name: v.optional(v.union(v.null(), v.string())),
        icon: v.optional(v.union(v.null(), v.string())),
        metadata: v.optional(v.union(v.null(), v.string())),
        clientId: v.optional(v.union(v.null(), v.string())),
        clientSecret: v.optional(v.union(v.null(), v.string())),
        redirectUrls: v.optional(v.union(v.null(), v.string())),
        type: v.optional(v.union(v.null(), v.string())),
        disabled: v.optional(v.union(v.null(), v.boolean())),
        userId: v.optional(v.union(v.null(), v.string())),
        createdAt: v.optional(v.union(v.null(), v.number())),
        updatedAt: v.optional(v.union(v.null(), v.number()))
    })
        .index("clientId", ["clientId"])
        .index("userId", ["userId"]),
    oauthAccessToken: defineTable({
        accessToken: v.optional(v.union(v.null(), v.string())),
        refreshToken: v.optional(v.union(v.null(), v.string())),
        accessTokenExpiresAt: v.optional(v.union(v.null(), v.number())),
        refreshTokenExpiresAt: v.optional(v.union(v.null(), v.number())),
        clientId: v.optional(v.union(v.null(), v.string())),
        userId: v.optional(v.union(v.null(), v.string())),
        scopes: v.optional(v.union(v.null(), v.string())),
        createdAt: v.optional(v.union(v.null(), v.number())),
        updatedAt: v.optional(v.union(v.null(), v.number()))
    })
        .index("accessToken", ["accessToken"])
        .index("refreshToken", ["refreshToken"])
        .index("clientId", ["clientId"])
        .index("userId", ["userId"]),
    oauthConsent: defineTable({
        clientId: v.optional(v.union(v.null(), v.string())),
        userId: v.optional(v.union(v.null(), v.string())),
        scopes: v.optional(v.union(v.null(), v.string())),
        createdAt: v.optional(v.union(v.null(), v.number())),
        updatedAt: v.optional(v.union(v.null(), v.number())),
        consentGiven: v.optional(v.union(v.null(), v.boolean()))
    })
        .index("clientId_userId", ["clientId", "userId"])
        .index("userId", ["userId"]),
    jwks: defineTable({
        publicKey: v.string(),
        privateKey: v.string(),
        createdAt: v.number(),
        expiresAt: v.optional(v.union(v.null(), v.number()))
    }),
    rateLimit: defineTable({
        key: v.string(),
        count: v.number(),
        lastRequest: v.number()
    }).index("key", ["key"]),
    accountActivities: defineTable(AccountActivity)
        .index("byAuthUserId", ["authUserId"])
        .index("byNoticeStateAndLastActiveAt", ["inactivityNoticeState", "lastActiveAt"]),
    identitySuppressions: defineTable(IdentitySuppression)
        .index("byGoogleSubHash", ["googleSubHash"])
        .index("byEmailHash", ["emailHash"])
        .index("bySubscriptionId", ["lemonSqueezySubscriptionId"])
        .index("byCustomerId", ["lemonSqueezyCustomerId"]),
    billingSubscriptionLinks: defineTable(BillingSubscriptionLink)
        .index("bySubscriptionId", ["lemonSqueezySubscriptionId"])
        .index("byCustomerId", ["lemonSqueezyCustomerId"]),
    accountDeletionJobs: defineTable(AccountDeletionJob)
        .index("byUser", ["userId"])
        .index("byStatus", ["status"]),
    accountExportJobs: defineTable(AccountExportJob).index("byUserCreatedAt", [
        "userId",
        "createdAt"
    ]),
    threads: defineTable(Thread)
        .index("byAuthor", ["authorId"])
        .index("byAuthorUpdatedAt", ["authorId", "updatedAt"])
        .index("byAuthorPinnedUpdatedAt", ["authorId", "pinned", "updatedAt"])
        .index("byProject", ["projectId"])
        .index("byAuthorAndProject", ["authorId", "projectId"])
        .index("byAuthorAndProjectUpdatedAt", ["authorId", "projectId", "updatedAt"])
        .index("byTemporaryExpiresAt", ["temporaryExpiresAt"])
        .searchIndex("search_title", {
            searchField: "title",
            filterFields: ["authorId"]
        }),

    visualSearchRuns: defineTable(VisualSearchRun)
        .index("byMessageRequest", ["messageDocId", "requestKey"])
        .index("byExpiry", ["expiresAt"])
        .index("byUser", ["userId"]),
    messages: defineTable(Message)
        .index("byThreadId", ["threadId"])
        .index("byMessageId", ["messageId"]),
    modelProviderMetadata: defineTable(ModelProviderMetadata).index("byProviderModel", [
        "provider",
        "providerModelId"
    ]),
    sharedModelMetadataSnapshots: defineTable(SharedModelMetadataSnapshot).index("byProvider", [
        "provider"
    ]),
    userPersonas: defineTable(UserPersona)
        .index("byAuthor", ["authorId"])
        .index("byAuthorUpdatedAt", ["authorId", "updatedAt"]),
    threadPersonaSnapshots: defineTable(ThreadPersonaSnapshot).index("byThreadId", ["threadId"]),
    skills: defineTable(Skill).index("byUserSlug", ["userId", "slug"]),
    skillVersions: defineTable(SkillVersion).index("byUserSlugHash", ["userId", "slug", "hash"]),
    skillVersionInstructions: defineTable(SkillVersionInstructions)
        .index("byVersionId", ["versionId"])
        .index("byUserId", ["userId"]),
    threadSkills: defineTable(ThreadSkill)
        .index("byThread", ["threadId"])
        .index("byVersion", ["versionId"])
        .index("byUserSlug", ["userId", "slug"]),

    sharedThreads: defineTable(SharedThread).index("byAuthorId", ["authorId"]),
    streams: defineTable(ResumableStream).index("byThreadId", ["threadId"]),
    streamDeltas: defineTable(StreamDelta)
        .index("byStreamIdSeq", ["streamId", "seq"])
        .index("byCreatedAt", ["createdAt"]),
    // apiKeys: defineTable(ApiKey)
    //     .index("byUser", ["userId"])
    //     .index("byUserProvider", ["userId", "provider"]),
    settings: defineTable(UserSettings).index("byUser", ["userId"]),
    userAccess: defineTable(UserAccess).index("byUser", ["userId"]),
    moderationCases: defineTable(ModerationCase)
        .index("byCaseId", ["caseId"])
        .index("byCreatedAt", ["createdAt"])
        .index("byUserCreatedAt", ["userId", "createdAt"])
        .index("byAuthUserCreatedAt", ["authUserId", "createdAt"]),
    moderationCaseUpdates: defineTable(ModerationCaseUpdate).index("byCaseCreatedAt", [
        "caseId",
        "createdAt"
    ]),
    moderationAppeals: defineTable(ModerationAppeal)
        .index("byCase", ["caseId"])
        .index("byUser", ["userId"])
        .index("byStatusCreatedAt", ["status", "createdAt"]),
    moderationEscalations: defineTable(ModerationEscalation)
        .index("byStatusCreatedAt", ["status", "createdAt"])
        .index("byAuthUserStatus", ["authUserId", "status"]),
    moderationIdentityBlocks: defineTable(ModerationIdentityBlock)
        .index("byEmailHash", ["emailHash"])
        .index("byCase", ["caseId"]),

    usageEvents: defineTable(UsageEvent).index("byUserDay", ["userId", "daysSinceEpoch"]),
    prototypeCreditAccounts: defineTable(PrototypeCreditAccount).index("byUser", ["userId"]),
    prototypeCreditReservations: defineTable(PrototypeCreditReservation)
        .index("byUserPeriod", ["userId", "periodKey"])
        .index("byUserPeriodActive", ["userId", "periodKey", "active"])
        .index("byUserMessageKey", ["userId", "messageKey"])
        .index("byUserCreatedAt", ["userId", "createdAt"]),
    prototypeCreditEvents: defineTable(PrototypeCreditEvent)
        .index("byUserPeriod", ["userId", "periodKey"])
        .index("byUserMessageKey", ["userId", "messageKey"])
        .index("byUserCreatedAt", ["userId", "createdAt"]),
    prototypeToolCallReservations: defineTable(PrototypeToolCallReservation)
        .index("byUserPeriod", ["userId", "periodKey"])
        .index("byUserPeriodActive", ["userId", "periodKey", "active"])
        .index("byUserMessageKey", ["userId", "messageKey"])
        .index("byUserCreatedAt", ["userId", "createdAt"]),
    usageResetGrants: defineTable(UsageResetGrant)
        .index("byUserCreatedAt", ["userId", "createdAt"])
        .index("byScopeCreatedAt", ["scope", "createdAt"])
        .index("byScopeDeliveryCreatedAt", ["scope", "delivery", "createdAt"]),
    usageResetAcknowledgements: defineTable({
        userId: v.string(),
        grantId: v.id("usageResetGrants")
    }).index("byUserGrant", ["userId", "grantId"]),
    usageResetRedemptions: defineTable(UsageResetRedemption).index("byUserGrant", [
        "userId",
        "grantId"
    ]),
    lemonSqueezySubscriptions: defineTable(LemonSqueezySubscription)
        .index("byUser", ["userId"])
        .index("bySubscriptionId", ["lemonSqueezySubscriptionId"]),
    lemonSqueezyWebhookEvents: defineTable(LemonSqueezyWebhookEvent).index("byEventId", [
        "eventId"
    ]),

    projects: defineTable(Project)
        .index("byAuthor", ["authorId"])
        .searchIndex("search_name", {
            searchField: "name",
            filterFields: ["authorId"]
        }),

    pdfValidations: defineTable({
        storageKey: v.string(),
        objectVersion: v.string(),
        pageCount: v.optional(v.number()),
        error: v.optional(v.string()),
        checkedAt: v.number()
    }).index("byStorageKey", ["storageKey"]),

    importJobs: defineTable(ImportJob)
        .index("byAuthorUpdatedAt", ["authorId", "updatedAt"])
        .index("byAuthorStatusUpdatedAt", ["authorId", "status", "updatedAt"])
        .index("byStatusUpdatedAt", ["status", "updatedAt"]),

    importJobSources: defineTable(ImportJobSource)
        .index("byJobId", ["jobId"])
        .index("byJobIdAndClientSourceId", ["jobId", "clientSourceId"]),

    importJobThreads: defineTable(ImportJobThread)
        .index("byJobId", ["jobId"])
        .index("byJobIdAndStatus", ["jobId", "status"])
        .index("byJobIdAndDocumentKey", ["jobId", "documentKey"])
        .index("byStatusUpdatedAt", ["status", "updatedAt"]),

    generatedImages: defineTable(GeneratedImage)
        .index("byUserId", ["userId"])
        .index("byUserIdAndCreatedAt", ["userId", "createdAt"])
        .index("byUserIdAndIsArchivedAndCreatedAt", ["userId", "isArchived", "createdAt"])
        // One index per combination of library filter groups, so any selection
        // reads only matching rows. Names must match getIndexName in lib/generated_image_query_plan.ts.
        .index("byUserArchivedModelCreatedAt", ["userId", "isArchived", "modelId", "createdAt"])
        .index("byUserArchivedResolutionCreatedAt", [
            "userId",
            "isArchived",
            "resolution",
            "createdAt"
        ])
        .index("byUserArchivedAspectCreatedAt", [
            "userId",
            "isArchived",
            "aspectRatioBucket",
            "createdAt"
        ])
        .index("byUserArchivedOrientationCreatedAt", [
            "userId",
            "isArchived",
            "orientation",
            "createdAt"
        ])
        .index("byUserArchivedModelResolutionCreatedAt", [
            "userId",
            "isArchived",
            "modelId",
            "resolution",
            "createdAt"
        ])
        .index("byUserArchivedModelAspectCreatedAt", [
            "userId",
            "isArchived",
            "modelId",
            "aspectRatioBucket",
            "createdAt"
        ])
        .index("byUserArchivedModelOrientationCreatedAt", [
            "userId",
            "isArchived",
            "modelId",
            "orientation",
            "createdAt"
        ])
        .index("byUserArchivedResolutionAspectCreatedAt", [
            "userId",
            "isArchived",
            "resolution",
            "aspectRatioBucket",
            "createdAt"
        ])
        .index("byUserArchivedResolutionOrientationCreatedAt", [
            "userId",
            "isArchived",
            "resolution",
            "orientation",
            "createdAt"
        ])
        .index("byUserArchivedAspectOrientationCreatedAt", [
            "userId",
            "isArchived",
            "aspectRatioBucket",
            "orientation",
            "createdAt"
        ])
        .index("byUserArchivedModelResolutionAspectCreatedAt", [
            "userId",
            "isArchived",
            "modelId",
            "resolution",
            "aspectRatioBucket",
            "createdAt"
        ])
        .index("byUserArchivedModelResolutionOrientationCreatedAt", [
            "userId",
            "isArchived",
            "modelId",
            "resolution",
            "orientation",
            "createdAt"
        ])
        .index("byUserArchivedModelAspectOrientationCreatedAt", [
            "userId",
            "isArchived",
            "modelId",
            "aspectRatioBucket",
            "orientation",
            "createdAt"
        ])
        .index("byUserArchivedResolutionAspectOrientationCreatedAt", [
            "userId",
            "isArchived",
            "resolution",
            "aspectRatioBucket",
            "orientation",
            "createdAt"
        ])
        .index("byUserArchivedModelResolutionAspectOrientationCreatedAt", [
            "userId",
            "isArchived",
            "modelId",
            "resolution",
            "aspectRatioBucket",
            "orientation",
            "createdAt"
        ])
        .index("byGenerationJobIdAndStorageKey", ["generationJobId", "storageKey"])
        .searchIndex("search_text", {
            searchField: "searchText",
            filterFields: [
                "userId",
                "isArchived",
                "modelId",
                "resolution",
                "aspectRatioBucket",
                "orientation"
            ]
        }),

    generatedImageFacets: defineTable(GeneratedImageFacets).index("byUserId", ["userId"]),

    imageGenerationJobs: defineTable(ImageGenerationJob)
        .index("byUserIdAndCreatedAt", ["userId", "createdAt"])
        .index("byUserIdStatusAndCreatedAt", ["userId", "status", "createdAt"])
        .index("byFalRequestId", ["falRequestId"]),

    referenceUploads: defineTable({
        userId: v.string(),
        key: v.string(),
        usedAt: v.optional(v.number())
    })
        .index("byKey", ["key"])
        .index("byUserIdAndUsedAt", ["userId", "usedAt"])
        .index("byUsedAt", ["usedAt"]),

    computers: defineTable(Computer)
        .index("byUserId", ["userId"])
        .index("byStatusAndLastUsedAt", ["status", "lastUsedAt"])
        .index("bySessionStateAndUpdatedAt", ["sessionState", "updatedAt"])
        .index("byExecutionAndUpdatedAt", ["executionInProgress", "updatedAt"])
        .index("byOperationAndUpdatedAt", ["operation", "updatedAt"])
        .index("byOverLimitSince", ["overLimitSince"]),
    computerKeys: defineTable(ComputerKey).index("byUserId", ["userId"])
})
