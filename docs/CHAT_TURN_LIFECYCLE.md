# Chat turn admission and persistence

The chat HTTP action uses an internal readiness query for account-deletion status,
the model registry (including its settings), credit plan, and preflight thread
context. This result contains provider credentials and must never be exposed to
the browser or a public query. It is a snapshot, not a reservation or durable
authorization.

## Boundaries that remain separate

- Model and tool reservations retain their own idempotency keys and release paths.
  Context rejection and hosted-to-BYOK fallback still release or replace the model
  reservation. Tool admission still happens before each external tool execution.
- After insertion/edit/retry, a fresh query returns committed messages and the
  persona snapshot. Preflight context must not replace this read: retries can
  delete descendants and reuse an assistant's public message ID.
- Message insertion and stream registration recheck account deletion and ownership.
  Registration also requires the actual assistant document to still exist, not
  just its reusable public message ID.
- Billing settlement remains separate from answer finalization. A billing failure
  must not roll back a successfully saved answer. External model calls, downloads,
  and Node parsing remain outside database transactions.

## Generation runs in a scheduled action

`POST /chat` admits the turn, registers the stream, publishes live state, and returns
JSON (`threadId`, `streamId`, and the message IDs). It does not stream the answer.
`streams.scheduleTurn` schedules `chat_stream.runTurn` and records the scheduled job
ID on the stream in the same mutation, so a turn never runs without the watchdog
knowing its job. If that mutation fails, nothing was scheduled, and the route
releases live state and its setup reservations.

`runTurn` has no auth context. The job carries the user ID, which model resolution
uses instead of `ctx.auth`, so nothing in the generation path depends on the
sender's token staying valid. The action rereads readiness and committed context,
runs the model, and writes output through `chat_http/stream_delta_writer.ts`:

- Chunks are buffered for about 80 ms and written as one `streamDeltas` row per batch.
  Lifecycle chunks (start, tool input and output, file, error, finish) flush
  immediately. Adjacent text, reasoning, and tool-input deltas are merged first.
- Each row is a JSON batch capped at 64 KiB. Oversized text and tool-input deltas are
  split. Oversized tool outputs, tool inputs, and files are left out of the live
  stream; that tool shows as running until finalization saves the full part.
- Rows carry a per-stream `seq`, and writes are serialized, so `seq` order is commit
  order. A failed write is logged and skipped. The live view can miss it, but the
  terminal snapshot is authoritative.

The assistant message is not written during generation. The terminal snapshot,
usage event, stream finalization marker, and live-state clearing commit in one
mutation (`messages.finalizeStream`). Replaying it does not emit another usage
event, and writes after finalization are rejected. Delta rows are deleted a minute
after finalization; an hourly cron sweeps any row older than an hour.

## Reading the live answer

Every tab, including the sender's, follows a turn the same way. `useStreamDeltas`
subscribes to `streams.getStreamDeltas` with an `afterSeq` cursor and reduces the
chunks with `src/lib/stream-delta-reducer.ts`. The cursor advances every few rows,
so a row is resent only a few times. A window is at most 64 rows, which keeps a full
window a few MiB under Convex's per-transaction read limit. The last query result is
kept while the cursor moves, so stop and finish state never flicker.

A refreshed or late-joining tab replays the stream from its first row. The client
reveals trailing text at a steady per-frame rate; the server does not smooth output.

## Stream ownership

Stream registration writes the thread's `lastStreamId` and the assistant document's
`generationStreamId`, and the stream row records both assistant message IDs.
Finalization carries the stream ID and the actual assistant document ID; delta
writes carry the stream and thread IDs and are rejected once the stream finalizes.
A superseded stream cannot replace the newer stream's message, restart its own live
state, or clear the newer live flag. The last-stream marker survives stop and
completion so delayed writes can still be rejected. An older turn writing a
different assistant document may still finish its own answer; it only loses the
right to clear the newer turn's live state.

## Stopping

Stop calls the `streams.requestStop` mutation; `DELETE /chat` does the same for HTTP
callers. It sets `stopRequestedAt` and leaves live state set until the turn
finalizes. The writer sees the flag on its next delta write, or through a 750 ms
poll while no deltas are flowing (time to first token, long tool calls), and aborts
generation. The action then saves its partial answer through normal finalization.
A Stop pressed while the POST is still in flight is queued on the client and sent
once the stream ID arrives.

`forceFinalizeStoppedStream` runs 5 s after Stop. While the scheduled job is pending
or in progress, or not yet recorded, it re-checks every 3 s for up to 20 s after the
stop, so the action's own finalization wins. After that it recovers the stream.

## Crash recovery

`checkStreamHealth` runs every 30 s while a stream is unfinalized. It recovers the
stream when the scheduled job has failed, been cancelled, or finished without
finalizing, or once 11 minutes have passed (past Convex's 10-minute action limit).

Recovery unlocks first: one small mutation sets `finalizedAt` and clears live state,
so a failed rebuild can never leave a thread live. If the assistant message is still
empty, `rebuildRecoveredMessage` rebuilds it from the deltas 48 rows at a time,
chaining pages, and deletes the deltas after the last page. Keep this split; a
single rebuild mutation can exceed read limits and stall the watchdog.

- Tool calls without a result are saved as failed calls, so the next turn never
  sends the provider a tool call without its result.
- Model name and provider come from the stream's start chunk.
- A turn that produced nothing and was not stopped gets an "interrupted" error part.
- A retry or edit that takes the message over ends the rebuild.

## Subscriptions

`messages` changes only at admission and finalization, so every tab keeps its
message-history subscription for the whole turn, and thread details, sidebar
pagination, and search are not invalidated mid-stream. Message history and composer
hydration use ordinary Convex subscriptions, so their `skip` guards release them
immediately. The general cache retains idle subscriptions for five minutes and
remains useful for other queries. Command-palette search subscribes only while open
and releases immediately when closed.

Usage has three consumers: the header quick view and the billing/profile settings
pages. The header uses the same controlled open state for its desktop popover and
mobile drawer; usage subscribes only while open, and collapsing header controls
closes it. Settings pages remain subscribed while mounted. All three use ordinary
subscriptions, retaining only an account-scoped display cache after closing or
navigation. The separate plan/access subscription remains active for feature gates.

## Attachment admission

PDFs emitted as native model input are collected and deduplicated before conversion.
The database checks validation records in batches of up to 100, checking current R2
metadata identity for each key. Cache misses go through the Node action, which
independently rechecks metadata before parsing. Over-limit and cached unreadable
files remain rejected; foreign URLs cannot bypass admission.

Successful PDF admission and generated-image preparation are reused within one
turn. Failed image preparation can retry on the later context pass. The final
committed history is still checked, including any attachments absent from preflight.

## Expected function executions

For a normal successful turn in an existing thread with no enabled tools or special
attachments, the fixed path is the HTTP action, readiness, model reservation,
message insertion, stream registration, live-start mutation, turn scheduling, the
generation action, its initial stop check, its readiness and committed-context
queries, the terminal mutation, and credit settlement.

Each turn also adds delta writes (two lifecycle rows plus about one per 80 ms of
output), a health check every 30 s, and delta cleanup. Each delta write reruns
`getStreamDeltas` once per subscribed tab. Title generation, fallback, tool
accounting, quiet-period stop polls, reactive query reruns, and background work add
to this count. This is not a fixed total for the whole browser session; other open
tabs and retained queries also affect executions.

For P cached PDFs in one batch, admission adds P R2 component metadata queries plus
one batch query, instead of three executions per PDF. Each cache miss adds the four
executions of Node validation and persistence. Cold admission is consequently more
expensive than warm admission; that extra independent check preserves correctness.

Tests exercise the database functions through convex-test for stale ownership,
replayed completion, deletion during setup, edited history, cached PDF decisions,
stopping, and paged crash recovery. These are deterministic regression tests, not
production concurrency or cost measurements.
