## Repo Notes
- Use bun. NO NPM!

- The test command is `bun run test`, NOT `bun test`.

- Do not run a dev server. Assume one is already running unless the user explicitly asks you to start/stop it.

- Much of this app is Auth gated so do not attempt to perform any visual verification using browser MCPs, skills, or tools. It will NOT work. Check your code instead or ask the user to verify once at the END.

- When writing/modifying UI, always use theme based variables. Do not hardcode radius values, use theme.radius.sm/md/lg/xl. IF YOU HARDCODE, YOUR WORK WILL BE AUTOMATICALLY REJECTED.

- Read [MODEL_PROVIDER_GUIDE.md](docs\MODEL_PROVIDER_GUIDE.md) first when tasked with adding or modifying model entries.

- Follow [TEST_WRITING_GUIDE.md](./docs/TEST_WRITING_GUIDE.md) when adding, removing, or refactoring tests.

- Follow [COMMIT_CONVENTIONS.md](./docs/COMMIT_CONVENTIONS.md) when writing any commit message. No type prefixes (`feat:`, `fix:`).

- Follow [UI_COPY.md](./docs/UI_COPY.md) when writing or changing any user-facing text. Labels and titles are Title Case; sentences, statuses, and descriptions are sentence case.

- Follow [SURFACES.md](./docs/SURFACES.md) when building or restyling any surface. It routes generated content to Spotlight and floating UI to Glass.

- Follow [ARTWORK.md](./docs/ARTWORK.md) when adding a full-page state or a roomy empty state. It says where the panda mascot belongs and has the prompts. You can't draw her, so remind the user to generate the image and give them the filled-in prompt.

- Follow [PANDA_CALENDAR.md](./docs/PANDA_CALENDAR.md) when adding or changing a day the panda marks in a new chat, or what she says on it.

- Never relay media through Convex, in either direction: serving, uploading, ingesting, or retrying. Use the media Worker, a signed R2 URL, or an R2 copy; Convex only signs requests and records metadata. No fallbacks. If a direct path fails, let it fail visibly and fix it. Convex may read a file only to work on its contents. Follow [FAL_R2_INGEST_WORKER.md](./docs/FAL_R2_INGEST_WORKER.md) when adding or changing a media path.

- The license list on `/licenses` and in Settings is generated at build time from the packages we ship, so most new dependencies need nothing. Add an entry in [third-party-licenses-plugin.ts](./vite_plugins/third-party-licenses-plugin.ts) when `node_modules` can't cover it:
  - Code, icons, or fonts copied into the repo: `COPIED_SOURCES`.
  - A package published without a license file or a usable license name: `PACKAGE_FIXES`.
  - A package only imported from CSS: `STYLESHEET_PACKAGES`.

- Local development uses cloud Convex plus the local image optimizer. The user normally runs:
  ```
  bun run dev
  ```
  This starts Vite and the local image optimizer against the cloud dev deployment. Do not start it yourself unless asked.
- Convex cloud dev does not hot-reload from local files. When backend/schema changes need to reach the cloud dev deployment, run:
  ```
  bun run cloud:dev:push
  ```
- Staging and production deploys must keep Convex and the frontend in sync. Do not push `origin/staging` or `origin/main` directly for deploys unless the user explicitly asks for a manual Git-only push. Use:
  ```
  bun run staging:deploy
  bun run prod:deploy
  ```
  These commands verify the branch/worktree, run typecheck/tests, push the matching Convex deployment, then push the matching Git branch.
- Deployment branches:
  - `staging` deploys to the staging Convex deployment and Vercel preview/staging domain.
  - `main` deploys to production Convex and production Vercel.
