# Media ingestion Worker

Convex never relays media. It signs requests, checks permissions, and records metadata, while the
bytes travel between the browser, the Worker, the sandbox, the provider, and R2. Convex egress and
action memory are expensive, and a relay that works hides whatever broke the direct path.

**There are no fallbacks.** If a direct path fails, the job fails visibly and gets fixed. Never add a
branch that downloads or uploads the file through Convex instead.

| Media | Path | If it fails |
|---|---|---|
| Generated images | fal → Worker `/ingest` → R2 | The job is marked as failed to store and keeps its fal URLs, so the user can retry |
| Read aloud | OpenRouter → Worker `/speech` → browser and R2 | The request fails |
| Voice input | Browser → Worker `/transcribe` → OpenRouter | The request fails |
| Imported attachments | Source → Worker `/import-attachment` → R2 | A bad file is skipped; a Worker failure fails the thread |
| Uploads | Browser → R2, with a signed URL | The upload fails |
| Sandbox files | Sandbox → R2, with a signed URL | The file is listed as an error beside the result |
| Chosen search images | R2 → R2, with `CopyObject` | The message's visuals fail |
| Images in chat history | The model provider fetches the public URL | The provider reports it |

Some features still read a file in Convex because they work on its contents: shrinking search images
and oversized reference images, private blurs, and counting PDF pages. Images for Ollama, and PDFs for
custom providers in chat mode, are inlined because those APIs don't take URLs. Text files are read into
the prompt, and account exports are assembled there. Images a chat model returns inline arrive inside
its reply.

Generated images use `generations/<userId>/<jobId>-<index>-fal.<extension>`. The key is the same on
every attempt, so a retry reuses whatever already reached R2. Read-aloud recordings use
`tts/<userId>/<hash>-speech.wav`. Request formats are shared by Convex and the Worker, so changing one
requires deploying both. The Worker owns no durable job state.

## Configure an environment

The Wrangler config contains cloud development, staging, and production environments. Verify each
`bucket_name` in `workers/fal-r2-ingest/wrangler.jsonc` before deploying.

Authenticate Wrangler and set a different shared secret in each environment:

```powershell
bunx wrangler login

bunx wrangler secret put FAL_R2_INGEST_SECRET --config workers/fal-r2-ingest/wrangler.jsonc --env=""
bunx wrangler secret put FAL_R2_INGEST_SECRET --config workers/fal-r2-ingest/wrangler.jsonc --env staging
bunx wrangler secret put FAL_R2_INGEST_SECRET --config workers/fal-r2-ingest/wrangler.jsonc --env production
```

Deploy the cloud-development Worker manually when its code changes:

```powershell
bun run fal:r2:worker:deploy:cloud-dev
```

`bun run staging:deploy` and `bun run prod:deploy` deploy their matching Worker before Convex and
the frontend. This makes new Worker routes available before Convex starts issuing requests to them.

Append `/ingest` to the deployed Worker URL and set the matching Convex environment:

```dotenv
FAL_R2_INGEST_URL="https://<worker-host>/ingest"
FAL_R2_INGEST_SECRET="<same-environment-secret>"
```

Push the environment and Convex backend using the repository's normal environment and deployment
commands. Missing credentials or a URL without the exact `/ingest` path blocks new fal submissions.

## Validate

```powershell
bun run fal:r2:worker:typecheck
bun run check-types
bun run test
```

After enabling it, generate an image and confirm the Worker handles one `/ingest` request, the image
appears normally, and the stored object key ends in `<jobId>-<index>-fal.<extension>`.

For generated images the Worker accepts HTTPS sources under `*.fal.media`, follows at most three
validated redirects, limits each streamed asset to 100 MiB, and gives the upstream request two
minutes. Imported attachments can come from any public URL and follow the 15 MB upload limit.
