# SilkChat Bridge

A tray app for Windows, and a menu bar app for Macs, that lets SilkChat use the Ollama and ComfyUI on
someone's own computer. It checks a key on every request, passes on only what SilkChat needs, and runs
the Cloudflare tunnel.

People set it up with the guides under Settings → AI Setup → Providers
([bridge-steps.tsx](../src/components/settings/bridge-steps.tsx)). Both use
the latest GitHub release.

## Commands

| Command | What it does |
| --- | --- |
| `bun run bridge:dev` | Opens the window in a browser with a stand-in backend, for UI work |
| `bun run bridge:test` | Runs the Rust tests |
| `bun run test tests/bridge` | Runs the proxy tests |
| `bun run bridge:build` | Builds `SilkChatBridge.exe`, or `SilkChatBridge-Mac.zip` on a Mac, in `bridge/dist` |

`bridge:test` and `bridge:build` need stable Rust and a C++ toolchain: the Visual Studio C++ Build
Tools on Windows, or Xcode's command line tools on a Mac. A Mac also needs
`rustup target add aarch64-apple-darwin x86_64-apple-darwin`, because the app runs on both kinds.

`BRIDGE_RETURN_ADDRESS` is the server finished ComfyUI images are reported to (its `.convex.site`
address). GitHub has it as a secret and builds it into releases. A build without it asks for a Return
Address, which the ComfyUI guide shows on every site but silkchat.dev.

## Releasing

1. Change `version` in `src-tauri/tauri.conf.json` and push it to `main`.
2. Tag that commit with the same version and push the tag:
   `git tag bridge-v1.0.1 && git push origin bridge-v1.0.1`

[bridge.yml](../.github/workflows/bridge.yml) tests and builds it on GitHub, then publishes the
release. The guides link to whichever release GitHub marks as latest, so a release of anything else in
this repo needs `--latest=false`.

A version with a suffix, such as `1.1.0-beta.1`, is released as a test version. The guides don't link
to it.

## Macs

macOS refuses apps that a browser downloaded unless their maker pays Apple for a certificate, which we
don't. `curl` doesn't mark what it downloads, so people install Bridge with one line in Terminal:

```
curl -fsSL https://github.com/medy17/SilkChat/releases/latest/download/install-mac.sh | sh
```

The same line updates it. [install.sh](./mac/install.sh) is that script, and
[test.sh](./mac/test.sh) installs and tries each build on GitHub's Mac, with a screenshot in the run's
artifacts.

## Layout

- `ui/`: the window. It reuses SilkChat's components and theme. `bridge.ts` holds the calls to the
  desktop side.
- `src-tauri/src/`: the desktop side. `supervisor.rs` runs the proxies and tunnels and writes the
  statuses, `settings.rs` stores and checks settings, `runtime.rs` downloads Bun and cloudflared,
  `cloudflare.rs` signs in to Cloudflare and creates tunnels, and `windows.rs` and `macos.rs` cover what each system does its own way: protecting settings, starting at
  sign-in, and stopping child processes.
- `proxy/`: what answers SilkChat, bundled to one file that Bun runs, one process per provider.
  - `ollama.ts` allows listing models, reading one, and chatting.
  - `comfyui/` turns saved workflows into ones ComfyUI can run (`graph.ts`), finds their settings
    (`workflow.ts`), and runs and reports jobs (`proxy.ts`).
- `licenses.ts`: adds the Rust crates to the Licenses page. The rest of that list works like
  SilkChat's own, in `vite_plugins/third-party-licenses-plugin.ts`.

## Connecting Cloudflare

Connect Cloudflare opens Cloudflare's own sign-in in the browser, where people pick a domain. Bridge
then creates a tunnel at `ollama.` or `comfyui.` on that domain, or `comfyui-2.` and so on if the name
is taken. cloudflared does all of it, so Bridge never sees a password.

Signing in gives cloudflared a certificate that can manage every tunnel in the account. Bridge deletes
it once the tunnel is made, and keeps a token that can only run that tunnel. That's also why removing
a tunnel in Bridge leaves it in the Cloudflare account. The certificate can't be limited to less, and
the API token inside it stays valid until someone deletes it in Cloudflare, so the guides say how.

Add to SilkChat copies the key and opens the provider in SilkChat with its address filled in. The key
is never part of the link.

## How it runs

| | SilkChat's side (the tunnel points here) | Default local port |
| --- | --- | --- |
| Ollama | `127.0.0.1:11435` | 11434 |
| ComfyUI | `127.0.0.1:11436` | 8188 |

- Settings, keys, and unfinished jobs are in `%LOCALAPPDATA%\SilkChat\Bridge` on Windows, where
  settings are encrypted for the user. On a Mac they're in
  `~/Library/Application Support/SilkChat/Bridge`, which only that user can open.
- Bun and cloudflared are downloaded on first use and checked against the hashes in `runtime.rs`.
  Update the URL, filename, and hashes together.
- To update Bridge on Windows, quit it from the tray (or run it with `--quit`), replace the `.exe`, and open it.
  If it moved, switch Start at Sign-In off and on again.
