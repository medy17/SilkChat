# Android App

The Android app is a Capacitor shell around the same frontend. `bun run android:build` builds
the frontend with `VITE_NATIVE_APP=1`, copies TanStack Start's prerendered SPA shell and client
assets into `android-web/`, and syncs them into `android/`. Capacitor serves them from
`https://localhost`. Convex (including Better Auth on the Convex site) is called directly, and
the site's other `/api/*` routes are called on `VITE_APP_ORIGIN`.

```bash
bun run android:build         # cloud dev backend, API calls go to the dev tunnel (DEV_PUBLIC_URL)
bun run android:build prod    # production, reads envs/.env.android.prod
bun run android:open          # opens android/ in Android Studio
bun run android:live          # debug build that loads the running dev server (see below)
```

`android:live` installs a debug build that opens `http://localhost:3000` and runs
`adb reverse tcp:3000 tcp:3000`, so the phone reaches `bun run dev` over USB or wireless
debugging. Frontend changes then need only a reload; rerun it after native changes, and rerun
`adb reverse` after reconnecting the phone. The frontend detects the app at runtime there
(`window.Capacitor`), since the dev server renders the normal web build.

Building the APK needs Android Studio (or the Android SDK) and **JDK 21**. Capacitor 8 doesn't
build on JDK 17.

## What differs from the web

| Concern | Web | App |
| --- | --- | --- |
| Session | Better Auth cookies via the site's `/api/auth` proxy | Better Auth on the Convex site; `set-auth-token` stored in localStorage, sent as `Authorization: Bearer` (`bearer()` plugin) |
| Boot | Server reads cookies into `__SILK_BOOT_AUTH__` | Inline script reads the stored token (`buildNativeBootAuthScript`) |
| Google sign-in | OAuth redirect | Credential Manager ID token → `signIn.social({ idToken })` (Google blocks OAuth in WebViews) |
| Other `/api/*` | Same origin | `appFetch` → `VITE_APP_ORIGIN`, CORS in `src/lib/native-app-cors.ts`. The dev tunnel sits behind Cloudflare Access, so these (skill store, trend suggestions) only work in a dev build with an Access bypass for `/api/*` |
| Pro | Lemon Squeezy / Freemius checkout | Google Play Billing only (no links to web checkout) |
| Downloads | `<a download>` | Cache file + Android share sheet |
| Back button | Browser | Closes the open dialog/drawer/menu, else history back, else minimize |
| System bars | Browser chrome | Insets by Capacitor SystemBars; `AppChrome` plugin paints them the page colour |

Every native branch checks `IS_NATIVE_APP` from `src/lib/native/platform.ts`.

## Release compatibility

App users keep an old frontend until they update from Play. Convex functions the frontend calls
must stay backward compatible (add optional args, keep old return fields) for as long as old
versions are in use.

## One-time setup

### Google Cloud (sign-in)

In the GCP project that owns the existing web OAuth client:

1. Create an **Android** OAuth client for package `dev.silkchat.app`.
2. Add the SHA-1 of the **upload key** and of the **Play App Signing key** (Play Console →
   Test and release → App integrity). Play-installed builds are signed with the latter; missing
   it makes sign-in fail only for Play installs.
3. Add the debug keystore's SHA-1 for local builds.

The app requests ID tokens for the **web** client ID (`VITE_GOOGLE_WEB_CLIENT_ID`), the one Better
Auth already verifies, so the backend needs no new secret.

### Play Console (billing)

1. Create subscription `silkchat_pro` with base plan `monthly`. Other IDs need
   `VITE_GOOGLE_PLAY_PRO_PRODUCT_ID` / `VITE_GOOGLE_PLAY_PRO_BASE_PLAN_ID` and
   `GOOGLE_PLAY_PRO_PRODUCT_IDS` changed together.
2. Create a GCP service account, enable the Google Play Android Developer API, and invite the
   account in Play Console → Users and permissions with *View financial data* and *Manage orders
   and subscriptions*.
3. Real-time Developer Notifications: create a Pub/Sub topic, grant
   `google-play-developer-notifications@system.gserviceaccount.com` *Pub/Sub Publisher* on it,
   set it in Play Console → Monetization setup, and add a **push** subscription to
   `https://<deployment>.convex.site/webhooks/google-play?token=<GOOGLE_PLAY_RTDN_TOKEN>`.

Convex env (each deployment that serves the app):

```
GOOGLE_PLAY_PACKAGE_NAME=dev.silkchat.app
GOOGLE_PLAY_PRO_PRODUCT_IDS=silkchat_pro
GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL=...
GOOGLE_PLAY_SERVICE_ACCOUNT_PRIVATE_KEY=-----BEGIN PRIVATE KEY-----\n...
GOOGLE_PLAY_RTDN_TOKEN=<random string>
```

The purchase flow: the app buys with `obfuscatedAccountId` = the user's ID and doesn't
acknowledge. `google_play.verifyPurchase` refetches the token from the Play Developer API,
stores it in `googlePlaySubscriptions`, recomputes the plan from Lemon Squeezy and Play together
(`syncBillingPlan`), then acknowledges. Notifications only name a token and go through the same
refetch. Account deletion and suspensions cancel Play subscriptions like Lemon Squeezy ones.

### Production checklist

- `envs/.env.android.prod` (gitignored) has the browser-exposed prod values. Copy
  `VITE_CLOUDFLARE_IMAGE_HOST` and PostHog values from Vercel to match the web build.
- Add `https://localhost` to the production R2 bucket's CORS origins (`intern3-user-files`);
  cloud dev already has it.
- Deploy the backend with `bun run prod:deploy` before shipping an app that depends on it.
- Data safety form, content rating, and the account deletion URL in Play Console.
- Play's AI-generated content policy requires an in-app way to report offensive output.
- New personal developer accounts need a closed test with 12 testers for 14 days before
  production access.
