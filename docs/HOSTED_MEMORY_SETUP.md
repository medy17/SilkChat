# Hosted Memory Setup

SilkChat treats Supermemory as deployment infrastructure, not as a user-connected account.
Users never enter a Supermemory API key and their existing personal Supermemory memories are not
imported.

## Supermemory account and dashboard model

Create the deployment key in the Supermemory Developer Platform organization that should own
SilkChat's data and billing. The API describes settings, API keys, storage, and reset operations at
the organization level. A personal Supermemory product account is therefore not a second memory
store that SilkChat should try to synchronize with; it is only relevant if it is also the account
through which the deployment organization and API key are administered.

SilkChat uses one organization API key on the server. Each SilkChat user is isolated with a stable,
opaque `containerTag`, following Supermemory's documented multi-tenant container pattern. The raw
SilkChat user ID is never sent to Supermemory.

References:

- [Authentication and organization API keys](https://supermemory.ai/docs/authentication)
- [v5 migration guide](https://supermemory.ai/docs/migration/api-v5)
- [Profiles in v5](https://supermemory.ai/docs/migration/api-v5-profiles)

SilkChat calls the unversioned v5 routes (`/ns/{namespace}/...`). Each user's container tag is
used unchanged as their namespace, URL-encoded in the path.

## Organization context

Enable Organization Context in the Supermemory dashboard and use this exact prompt:

```text
Personal assistant memory. Content is user-assistant chat.

EXTRACT:
- Identity: "user lives in Berlin"
- Preferences: "user prefers concise answers"
- Relationships: "Maya is the user's sister"
- Projects and goals: "user plans to launch a budgeting app in June"
- Decisions: "user chose PostgreSQL"
- Constraints: "user cannot meet Fridays"
- Updates: "user now prefers tea, not coffee"

SKIP:
- Assistant output such as recipes, instructions, code, research, summaries, translations, search results, or creative work
- Preferences inferred from one request
- One-off requests, temporary details, hypotheticals, or supplied material
- Generic knowledge, duplicates, or unconfirmed facts
- Facts replaced by explicit corrections
```

This organization-wide filter owns the extraction policy (`organizationalContext` on
`PATCH /organization`). The shorter `supportingContext` sent with each conversation only identifies
the human user as the subject of memory.

## Environment

Configure these values in every Convex deployment:

```text
SUPERMEMORY_API_KEY=sm_...
SUPERMEMORY_CONTAINER_PREFIX=silkchat
```

`SUPERMEMORY_CONTAINER_PREFIX` is part of the stable per-user container identity. Set it once per
environment and do not change it after launch unless intentionally starting a new, empty memory
namespace. The key must belong to an organization where it has permission to delete container tags,
because account deletion removes the user's complete hosted-memory container.

Use the repository's environment sync commands to publish the values to cloud dev, staging, and
production. Do not expose either value through a `VITE_` variable.

## Product behavior

- Memory is enabled by default for new and existing browsers.
- The composer Tools flyout remains the turn-by-turn control; turning Memory off excludes it from
  that message's prompt and tool set and prevents that completed turn from being ingested.
- Enabled turns retrieve the user's profile and query-relevant memories before generation. After a
  successful visible response, SilkChat incrementally ingests the user/assistant turn under a
  stable, opaque per-thread `customId` with dynamic dreaming. Each ingestion identifies the human
  user as the subject of memory so assistant-authored answer material is treated as context rather
  than a durable fact about the user.
- Explicit add, update, and forget requests remain confirmation-card actions. A turn that creates
  one of these cards is not also ingested automatically, so confirmation cannot be bypassed.
- v5 has no direct memory write. An added memory is saved as its own small note document with
  `dreaming: "instant"`, and Supermemory extracts the memory from it shortly after, so it appears in
  lists a moment later and cannot be pinned as static. An edit saves the corrected note first, then
  forgets the original memory by id.
- `/settings/memory` lists, adds, edits, and forgets memories in the signed-in user's container.
  See [SETTINGS_LOADING.md](./SETTINGS_LOADING.md#memory-list) for how the list stays in place
  across changes.
- Existing BYOK settings are ignored. There is no memory migration or cross-account synchronization.
- Account exports include `memory/memories.json`.
- Account deletion deletes the user's Supermemory container before removing authentication data.

The schema temporarily retains the legacy per-user key field so existing Convex documents remain
valid. Application reads mask that field, and ordinary settings saves clear it. No bulk data
migration is required.
