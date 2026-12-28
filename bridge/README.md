# SilkChat Bridge

A Windows tray app that lets SilkChat use the Ollama and ComfyUI on someone's own PC. It checks a
key on every request, passes on only what SilkChat needs, and runs the Cloudflare tunnel.

People set it up with the guides under Settings → AI Setup → Providers
([bridge-steps.tsx](../src/components/settings/bridge-steps.tsx)). Both link to
the `.exe` in the latest GitHub release.

## Commands

| Command | What it does |
| --- | --- |
| `bun run bridge:dev` | Opens the window in a browser with a stand-in backend, for UI work |
| `bun run bridge:test` | Runs the Rust tests |
| `bun run test tests/bridge` | Runs the proxy tests |
| `bun run bridge:build` | Builds `bridge/dist/SilkChatBridge.exe` |

`bridge:test` and `bridge:build` need Windows, stable Rust for MSVC, and the Visual Studio C++ Build
Tools.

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

## Layout

- `ui/`: the window. It reuses SilkChat's components and theme. `bridge.ts` holds the calls to the
  desktop side.
- `src-tauri/src/`: the desktop side. `supervisor.rs` runs the proxies and tunnels and writes the
  statuses, `settings.rs` stores and checks settings, `runtime.rs` downloads Bun and cloudflared, and
  `windows.rs` covers encryption, sign-in startup, and stopping child processes.
- `proxy/`: what answers SilkChat, bundled to one file that Bun runs, one process per provider.
  - `ollama.ts` allows listing models, reading one, and chatting.
  - `comfyui/` turns saved workflows into ones ComfyUI can run (`graph.ts`), finds their settings
    (`workflow.ts`), and runs and reports jobs (`proxy.ts`).
- `licenses.ts`: adds the Rust crates to the Licenses page. The rest of that list works like
  SilkChat's own, in `vite_plugins/third-party-licenses-plugin.ts`.

## How it runs

| | SilkChat's side (the tunnel points here) | Default local port |
| --- | --- | --- |
| Ollama | `127.0.0.1:11435` | 11434 |
| ComfyUI | `127.0.0.1:11436` | 8188 |

- Settings, keys, and unfinished jobs are in `%LOCALAPPDATA%\SilkChat\Bridge`. Settings are encrypted
  for the Windows user.
- Bun and cloudflared are downloaded on first use and checked against the hashes in `runtime.rs`.
  Update the URL, filename, and hashes together.
- To update Bridge, quit it from the tray (or run it with `--quit`), replace the `.exe`, and open it.
  If it moved, switch Start at Sign-In off and on again.
