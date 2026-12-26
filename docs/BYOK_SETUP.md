# BYOK (Bring Your Own Key) Setup

This app supports both:

- an internal OpenRouter key managed by the deployment
- user BYOK keys stored per account

User BYOK keys are encrypted before storage and decrypted only at runtime.

## Required Encryption Variable

Set this in Convex:

```bash
ENCRYPTION_KEY=your_random_secret
```

Use a long random value. Do not reuse an example value.

## Supported BYOK Providers

Production chat BYOK is OpenRouter-only:

- `openrouter`

Direct provider identities in settings and registry metadata support provider grouping and stored preferences. Built-in production chat uses OpenRouter for hosted models and OpenRouter BYOK for user-provided keys.

## Internal Provider Environment Variables

These belong in Convex, not Vercel:

```bash
OPENROUTER_API_KEY=

# library image generation only
FAL_KEY=
```

`OPENROUTER_API_KEY` is required for hosted built-in chat models and speech-to-text. Built-in chat does not read `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, Google model keys, `XAI_API_KEY`, or `AI_GATEWAY_API_KEY`. Image generation uses fal.

## How Provider Resolution Works

A user's OpenRouter key only pays for chat replies. Titles, share questions, prompt tools, voice
input, read-aloud, and opening decisions always run on `OPENROUTER_API_KEY`, whatever the user's
settings say. Pass `internalOnly` to `getModel` for any new feature like these.

For chat replies on built-in models:

- **Disabled:** the user's key is never used.
- **Fallback:** the app's key serves the request. The user's key takes over when included usage runs
  out, when the chat exceeds the hosted context limit, or when hosted OpenRouter returns 402 or
  429 before the reply starts. Other provider errors are shown as they are.
- **Priority:** only the user's key is used. If it fails, the request fails.

Custom OpenRouter models always use the user's key. If a deployment has no `OPENROUTER_API_KEY`,
Fallback uses the user's key directly.

For built-in models, the available adapter list lives in `convex/lib/models.ts`.

## Where Provider Visibility Comes From

Two checks control whether hosted built-in chat models are visible and usable:

1. Convex must have `OPENROUTER_API_KEY`.
2. `VITE_ENABLED_INTERNAL_PROVIDERS` must include `openrouter`.

That means OpenRouter can be configured in Convex and still hidden in the UI.

## Security Notes

- Never commit provider keys.
- Never store user BYOK secrets in plain text.
- Rotate `ENCRYPTION_KEY` only with a key-migration strategy. Stored keys require the encryption key that produced their ciphertext.

## Related Docs

- [Model & Provider Guide](./MODEL_PROVIDER_GUIDE.md)
- [Setup Guide](./SETUP_GUIDE.md)
