# Decisions

## 2026-10-11 – V1 branch cut

**Decision:** Branch `v1` points at `ff2a32f` (`Update README.md`), the parent of the commit that added `AGENTS.md`. `docs/SPEC.md` was added in the following commit, so this cut is the last tree that contains neither file.

**Reason:** The V2 spec says to preserve V1 on branch `v1` before changing `master`. The milestone plan was adjusted to cut immediately before `AGENTS.md` and `docs/SPEC.md` were committed, so the legacy branch is the V1 application only.

## 2026-10-11 – Nuxt project root

**Decision:** The Nuxt project root is `app/`. Vue source lives in `app/app/` because that is Nuxt 4's default `srcDir`. The repository root is a pnpm workspace whose scripts delegate `pnpm lint`, `pnpm typecheck`, and `pnpm test` into `app/`.

**Reason:** The milestone plan asked for the Nuxt project root to be `/app/`. `AGENTS.md` requires those three commands from the repository root.

## 2026-10-11 – Dependency versions

**Decision:** Direct dependencies are the current stable releases that install together: Nuxt 4.6.1, Vue 3.5.43, Vue Router 5.4.0, Nuxt UI 4.11.3, Tailwind CSS 4.3.3, Zod 4.6.6, Drizzle ORM 0.45.4, drizzle-kit 0.31.11, better-sqlite3 13.0.3, Vitest 5.0.3, `@nuxt/test-utils` 4.3.3. Drizzle ORM 1.0 betas are not used. Node.js is 24.21.0, which satisfies Nuxt 4.6 (`^22.22.3 || ^24.15.0 || >=26`) and is the active LTS line. TypeScript is 6.0.3, not 7.0.2. pnpm is 10.33.3. Versions are pinned in `pnpm-lock.yaml`. `pnpm-workspace.yaml` allows build scripts for `better-sqlite3`, `esbuild`, `unrs-resolver`, and `vue-demi`.

**Reason:** The spec requires current stable versions, checked against current releases, and a lockfile. TypeScript 7.0.2 is newer, but `@typescript-eslint` 8.71 (via `@nuxt/eslint` 1.17.0) accepts only `typescript@>=4.8.4 <6.1.0`. pnpm 10 does not run dependency build scripts unless they are approved. `esbuild`, `unrs-resolver`, and `vue-demi` need those scripts. `better-sqlite3` is left unapproved because it loads the prebuilt binaries shipped in the package; approving it runs `node-gyp`, which the slim image cannot satisfy.

## 2026-10-11 – Baseline migration and database file

**Decision:** The first Drizzle migration (`0000_baseline`) creates no domain tables. Its SQL is `SELECT 1` so the migrator has one valid statement to record. On each connection the server sets `journal_mode = WAL` through the better-sqlite3 pragma API and creates the parent directory of the database file when it is missing. The default path is `/data/bookmark.db`, overridable with `DATABASE_PATH`. `MIGRATIONS_FOLDER` overrides the migrations directory; otherwise it is `drizzle` under the process working directory (`/app/drizzle` in the image).

**Reason:** The domain schema belongs to milestone M1. A comment-only migration file is not a statement the Drizzle migrator can run. WAL mode is required by the spec. The container data directory is `/data`, and local development needs a path that does not already exist.

## 2026-10-11 – Secret key and health response

**Decision:** Startup reads `BOOKMARK_SECRET_KEY`, `DATABASE_PATH`, and `MIGRATIONS_FOLDER` from `process.env` when the process boots. A missing or blank secret exits with status 1 and the message `BOOKMARK_SECRET_KEY is required`. The value is not logged, and its length is not checked yet. `GET /api/health` returns 200 `{ "status": "ok", "database": "ok" }` when `SELECT 1` succeeds, and 503 `{ "status": "error", "database": "error" }` when it does not. The body is a shared Zod schema.

**Reason:** The spec names `BOOKMARK_SECRET_KEY`, which is not Nuxt's `NUXT_` runtime-config prefix, and the value must be supplied to a built image without rebuilding. The health path and the liveness-plus-database check are specified; the JSON shape was agreed for this milestone. Key format is decided separately below.

## 2026-10-11 – Container user

**Decision:** The image runs as the `node` user that ships with `node:24.21.0-bookworm-slim` (uid 1000). `/data` is owned by that user and declared as a volume. The image listens on port 3000.

**Reason:** The spec requires a non-root container, a `/data` volume, and port 3000. That base image already uses uid 1000 for `node`, so a second group with the same id cannot be created. Uid 1000 still matches a typical host user for a bind mount.

## 2026-10-11 – M1 implementation choices

**Decision:** Record ids are UUIDv7. Sessions use Nuxt 4.6 `useSession`, sealed with the raw 32-byte `BOOKMARK_SECRET_KEY`. The session cookie is HttpOnly and SameSite=Lax, and Secure only when `SESSION_COOKIE_SECURE=true`. Secret values are stored as Base64 of a 12-byte IV, a 16-byte GCM tag, and the ciphertext. Passwords use argon2id with the `@node-rs/argon2` defaults (19 MiB, 2 passes, 1 thread) and must be at least 8 characters. The bootstrap admin is break-glass. Local login can be turned off with `LOCAL_LOGIN_ENABLED=false`. Trusted-header identities do not take over an existing local or OIDC username. A header user whose groups do not map becomes a viewer. Login failures are limited to 10 per 15 minutes per client IP. Unknown tag namespaces are created with the namespace name as the label, colour `#64748b`, sort 0, and the sidebar enabled. `is:` and `has:` are reserved query operators, so they are not tag namespaces; `has:link` and `has:check` are keywords rather than field keys. Scope sync updates attributes the payload manages and leaves other tags, links, fields, checks, and actions in place in every edit mode. User APIs cannot change locked entries, cannot change `field_ownership` managed paths, and cannot delete a managed entry unless its mode is `free`. Audit rows older than `AUDIT_RETENTION_DAYS` (default 365, `0` keeps everything) are deleted on startup. Icon uploads, favicon fetching, check execution, action execution, and `{{input.*}}` resolution are later milestones. `{{input.*}}` may be stored on action and check templates.

**Reason:** These are the spec's open choices, or the smallest behaviour that keeps automation from deleting user-added data and keeps Nuxt 4.6's request events. `nuxt-auth-utils` 0.5 targets an older h3 event, while Nuxt 4.6 already seals cookies and accepts a 32-byte password.

## 2026-10-11 – Secret key encoding

**Decision:** `BOOKMARK_SECRET_KEY` is standard Base64 (RFC 4648, with padding) that decodes to exactly 32 bytes. That decoded value is the AES-256-GCM key. Startup refuses when the variable is missing, blank, not valid Base64, or the wrong length.

**Reason:** AES-256-GCM needs a 32-byte key. Base64 was chosen so the env value is a single line without raw binary.

## 2026-10-11 – Later migrations

**Decision:** Domain migrations after `0000_baseline` are generated with `pnpm --dir app db:generate` from the Drizzle snapshot in `app/drizzle`. `0000_baseline` stays the first migration.

**Reason:** The baseline snapshot has no tables, so the next generate produces the real schema as the following migration instead of rewriting history.

## 2026-10-11 – Duplicate name and host

**Decision:** The entry editor treats a duplicate name or host as a confirmation step. The first save does not write when another entry already uses that name or host. The editor asks the user to confirm, and only the confirmed save is stored. Creating a public filter does not ask for a second confirmation.

**Reason:** A duplicate should be a deliberate choice, not a note beside a save that already happened. A public filter is already an explicit admin choice, so an extra dialog is not required.

## 2026-10-11 – Portal save, live updates, and logo

**Decision:** A duplicate name or host is HTTP 409 `confirm_duplicate` and does not write. The editor sends the same body again with `confirmDuplicates: true` only after the user confirms. Secret fields left out of a user update stay as they are, so a save or a history restore cannot replace a secret with `[redacted]`. `GET /api/v1/events` sends `entries` and `status` signals and no entry payload; the client refetches through the list endpoint, which still applies visibility, and it keeps the query, scroll position, and open editor. The logo is PNG or WebP, at most 512 KB. SVG uploads wait for the M3 sanitiser. The table uses letter avatars and the stored check status. Namespace rows are readable without signing in so a public sidebar can show labels and colours. `GET /api/v1/auth/options` reports whether local login and OpenID Connect are enabled, and does not include secrets.

**Reason:** Confirmation has to happen before the write. The editor does not have secret plaintext unless the user reveals it. A live-update event must not reveal an entry the list would hide. Icon files, favicon fetching, and check execution belong to later milestones.

## 2026-10-11 – Icons, favicons, and checks

**Decision:** Library icons use `lucide:<name>` and are read from the Lucide static set, whose names match the Feather names from V1. Uploaded icons use `upload:<id>` and are stored in the `icons.data` column. SVG uploads and fetched SVG favicons are sanitised before they are stored: scripts, event handlers, external references, and document-type declarations are removed. Favicon fetches follow only `http` and `https`, including private lab addresses, with TLS verification off unless an admin turns it on. Automatic fetches are skipped when `BOOKMARK_FAVICON_FETCH=0`. ICMP availability is detected with `ping`; a missing `CAP_NET_RAW` capability marks ICMP checks `unknown`. Browser checks lease visible stale checks and do not receive field values. `GET /metrics` is open unless `METRICS_TOKEN` is set. JSON expectations use a dot path, including numeric array indexes. Link buttons keep their text label beside the icon.

**Reason:** The icon set has to survive the production image without a database seed of every Lucide file. Sanitising SVG is required before storage. Lab devices are on private networks and often use private certificates, so those fetches stay allowed and unverified by default. Browser probes cannot see status codes or secret fields, and a missing ICMP capability must be visible instead of looking like an outage.

## 2026-10-12 – Action execution

**Decision:** Running an action is `POST /api/v1/entries/{id}/actions/{name}/execute`. When the action asks for confirmation, the request does nothing until `confirmed` is true. Runtime prompts are `{{input.<name>}}` and are declared on the action. Secret field values and password inputs are replaced with `[redacted]` in the response body and the audit diff. The shown body is cut at 4 KB. A user can run 30 actions per 15 minutes unless `ACTION_RATE_LIMIT` and `ACTION_RATE_WINDOW_MS` say otherwise. An action template is offered only when its query matches that visible entry, and an entry action of the same name wins. A token needs the `write` scope, or `admin` when the action requires an admin.

**Reason:** Device APIs are called by the server because the browser would be stopped by CORS. Confirmation has to be enforced on the server, not only in the page. The audit log must record the execution without keeping the secret that was sent.

## 2026-10-12 – Ansible collection

**Decision:** The collection is `ansible_collections/leeo86/bookmarks` version 2.0.0 and requires ansible-core 2.16 or newer. Its modules are GPL-3.0-or-later because they import Ansible. The application remains MIT. Field definitions can be updated with `PATCH /api/v1/fields/{id}` so the field module does not delete values to change a label. A repeated scope sync that matches the managed payload does not write, so checks keep their ids and Ansible reports unchanged. Action templates have no update route, so a changed template is deleted and created again. Removing one managed entry is `DELETE /api/v1/scopes/{scope}/entries/{externalKey}`, because the generic entry delete refuses anything the scope still owns. V1 group remarks are not imported; the group namespace label is "Group". V1 favicon URLs other than `img/icons/<name>.svg` are not stored as an icon override; the server fetches the favicon from the primary link. The entry module's check mode treats a masked secret as unchanged. `entries_sync` check mode uses the API dry run, which still compares secret values. Ansible's secret-name heuristic is turned off for `external_key` and field `key` because those are identifiers.

**Reason:** The spec requires an idempotent collection with check mode, a V1 import that does not read MySQL, and inventory sync. GPL applies to code that imports `ansible.module_utils`. Recreating a field would drop its values. Rewriting an unchanged entry reset check status. There is no first-class favicon override, and V1 has one namespace label rather than one remark per group.

## 2026-10-12 – Backup, CSV import, and releases

**Decision:** A backup is a zip whose `backup.json` is format 1, plus icon and favicon bytes. Secret field values are omitted unless the admin sets a passphrase. Those values are encrypted with PBKDF2-SHA256 (600,000 iterations) and AES-256-GCM, and the archive stores a check value so a wrong passphrase fails before any write. Restore is `merge` or `replace`, and `dryRun` rolls the write back. Merge matches entries by id, then by scope and external key, and does not delete entries that are absent from the archive. Replace deletes the current rows and writes the archive. CSV import is admin-only. A repeated name or host is reported and not written until `confirmDuplicates` is true. A git tag `v2.x.y` publishes `ghcr.io/leeo86/bookmark-page` as `2.x.y`, `2.x`, `2`, and `latest` for `linux/amd64` and `linux/arm64`.

**Reason:** The spec asks for a zip of the data and icons, secrets only on request, and a restore preview. Re-encrypting with a passphrase keeps the server key out of the file. CSV duplicates follow the same confirmation rule as the entry editor. Image tags match the spec’s `2.x.y`, `2.x`, `2`, and `latest` names.

## 2026-10-12 – Portal theme, views, and security headers

**Decision:** Development responses add `'unsafe-inline'`, `'unsafe-eval'`, and websocket sources so the Vite client can run. Production responses do not. V1 theme swatches are the accent seeds (red `#804040`, yellow `#808040`, pink `#804080`, green `#408040`, cyan `#408080`, blue `#404080`, grey `#6c757d`). The generated 50–950 scale is applied by overriding `--ui-color-primary-*`, `--ui-primary`, and `--ui-color-neutral-*`. Yellow and grey text use a darker generated step so contrast stays at least 4.5:1. `style-src` allows `'unsafe-inline'` because Nuxt UI injects component styles. The page policy is not sent on `/api/icons`, which keeps `default-src 'none'`. Production pages add a `sha256` source for each inline boot script, including the colour-mode snippet and the Nuxt runtime config, so `script-src` can stay `'self'` without `'unsafe-inline'`. Signed-in colour mode and per-tab view overrides live in `user_preferences`. Anonymous visitors use the `bp-color-mode` and `bp-theme` cookies. A filter's `view_mode` is the tab default. The `view` query parameter wins over that default. The name, icon, and description are anchors to the primary URL; a stretched link over the table row is not used. Secret columns stay masked in list payloads and reveal through the existing endpoint. The browser-tab icon is served from `/api/v1/favicon`.

**Reason:** The portal has to follow the admin accent without a colour flash, keep keyboard and pointer behaviour on real links, and show secrets only after an audited reveal. Inline component styles cannot satisfy a fully locked `style-src`. Multiple CSP headers are combined by the browser, so the icon route must not also receive the page policy.

## 2026-10-12 – Start page

**Decision:** The portal is a start page. Named accent presets copy the vivid Tailwind scales (Yellow uses amber, Grey uses slate) into `--ui-color-primary-*`. The earlier V1 swatches (`#804040`, `#404080`, and the rest) are no longer the seeds; a custom hex still keeps its chroma and only changes lightness. Filled controls and accent text pick a scale step that reaches 4.5:1. The page background is the setting `background`: `gradient` (default), `tint`, or `plain`. Fetched favicons sit on a light plate (`--bp-icon-plate`). Lucide icons are CSS masks in `currentColor`. Reachability changes only that icon: down is greyscale with a red dot, unknown adds an amber dot, and no check adds nothing. `state:online`, `state:offline`, and `state:unknown` are query nodes, not stored tags. `state:unknown` requires a check; `is:unknown` still matches an entry with no checks. Tiles are the default for new filters and for All. The `filters.view_mode` column default stays `list` so existing rows and old backups are unchanged. Edit mode is `sessionStorage` key `bp-edit-mode` for the browser tab, not a server preference. Facet visibility is `user_preferences.facets_open` or the `bp-facets` cookie. Tile size is `user_preferences.tile_size`. Inter is the variable face from `@fontsource-variable/inter`, loaded by `@nuxt/fonts` 1.0.1 with the `npm` provider so the build does not call Google. The CSS family is `Inter Variable`, which supplies weights 550 and 650. The whole tile or card is one primary link; secondary links and secret controls sit above it. Admin navigation is the collapsible sidebar plus the navbar toggle (`Open sidebar` / `Close sidebar`). There is no second link row on the settings page and no global check-defaults template.

**Reason:** The V1 seeds were dark theme values, so Blue rendered as navy and Red as salmon. A start page should lead with the favicon and the click, and keep editing and filters out of the way until they are asked for. Status columns made the page look like a monitor. The virtual `state` namespace answers "what is offline?" without writing tags. Local font files keep the production page on `font-src 'self'`. `img-src` also allows `data:` because the component library paints its icons as SVG data URLs; scripts stay limited to this origin.

## 2026-10-25 – App shell

**Decision:** The accent wash paints the banner only. The content area uses a neutral surface, stone for warm accents and slate for cool ones, unless the admin picks a neutral after the preset. Cards are the default view. The side nav lists views and facets; the filter slide-over is unused and `facets_open` stays in the database. Sidebar collapse is `user_preferences.sidebar_collapsed` or the `bp-sidebar` cookie. Per-tab grouping is `group_modes`. A tag's `display_label` is separate from its query token. The logo accepts PNG, JPEG, WebP, and sanitised SVG up to 1 MB. Below 768px the list stays a list. Edit controls and drag handles are visible only in edit mode. Focus rings use `:focus-visible`.

**Reason:** The round-2 page read as a tinted poster. The Linkwarden shell keeps the start-page behaviour and puts navigation where it can stay out of the cards. Display labels let `control-a` read as "Control A" without changing saved queries.

## 2026-10-29 — Readiness corrections

**Decision:** Correct the fourteen findings from the ICM readiness review on `fix/v2-readiness-2026-10-29`, based on the separate V2 branch. The user's request to fix all reviewed problems authorizes this corrective batch; V1 and master remain outside the coding scope.

Current field permissions govern historical responses and restore inputs, including definitions deleted or changed to secret. Hidden fields/actions survive ordinary editor saves, and forged writes to them are denied. Token scope checks apply to viewer-level writes too; global view management and admin-token issuance require admin scope. Child tokens cannot outlive the presenting token.

The drawer retains complete HTTP requests and exposes the advanced request options. Server HTTP checks use the same strict placeholder resolver for URLs, headers and bodies as actions. Every nonempty secret, regardless of length, is redacted from action output and audit URLs. Explicit link reveal is a signed-in, field-authorized, audited POST and returns a non-cacheable URL; ordinary responses remain masked.

The page CSP permits HTTP(S) connections because browser checks intentionally contact lab-device origins. Script sources stay restricted. A detected policy block is unknown. Tag quoting uses `namespace:"quoted value"`, preserving the distinction from a free-text phrase. Personal views use the active sidebar's edit dialog and move controls.

Backup format 1 gains optional preferences, defaulting to an empty list for old archives. No database schema migration is necessary. V1 values are copied exactly, populated unnamed columns get fallback labels, and supported non-HTTP schemes retain their type and host. Managed favicon work is deferred until commit and skipped for dry runs and unchanged upserts. Release publishing now depends on the reusable CI checks.

**Reason:** Passing baseline tests did not cover the reproduced permission and data-loss failures. Regression tests exercise malicious requests, historical permission changes, real HTTP requests, browser saves and migration edge cases. The user requested all findings be corrected together rather than another milestone implementation cycle.

## 2026-10-29 — Dependency security maintenance

**Decision:** Update Nuxt from 4.6.1 to the current patch 4.6.3 and pin targeted overrides for Undici 8.12.2 and fontless's esbuild 0.28.2. Registry metadata and GitHub advisories were checked on this date. The deepmerge 4.3.1 build dependency has no published fixed version for GHSA-gcqx-w48m-w2h4; apply a lockfile-bound pnpm patch rejecting prototype-bearing keys on both target and source, with an exploit regression test. Docker copies the patch before frozen installation. Other direct dependency versions remain pinned.

**Reason:** A fresh registry audit found additional advisories after the original review. Nuxt's patch removes the affected Nuxt/serializer/devtools dependencies; the targeted overrides address the fetch/font paths without a broad major-version upgrade. The upstream deepmerge advisory will remain visible to version-only audit tools even though the installed code is patched. No advisory is silently ignored.

## 2026-10-29 — Launcher clicks and text selection

**Decision:** A primary anchor covers the full card/tile, including favicon, title, host, description, fields and empty space. Passive content passes pointer events to that real anchor; explicit controls remain interactive above it. Holding Shift disables the overlay and restores ordinary text selection and the browser context menu without navigation. Alt-click requests a new window with popup features and noopener/noreferrer. Ctrl/Cmd, middle-click and keyboard activation retain native anchor behavior. Focused links/buttons handle Enter themselves instead of the global selected-entry shortcut.

**Reason:** The user reported that text and favicon layers swallowed launcher clicks and explicitly requested Shift for copying and Alt for a new window. This supersedes the earlier Shift-as-native-new-window convention. Browsers retain the final decision about a new window versus a tab; the feature requests a separate window without weakening opener isolation. Real-coordinate Chromium tests cover the full surface and modifiers in cards and tiles, plus secondary controls and keyboard activation.

## 2026-10-29 — Release V2 from main

**Decision:** Merge the complete tested V2 work into a new `main` default branch and release `v2.0.0` through the existing CI-gated GHCR workflow for amd64 and arm64. Preserve the legacy `master` and `v1` branches. Label release images with source, commit and version; pin the home-lab deployment by registry digest after backing up data, configuration and encryption keys.

**Reason:** The user explicitly requested the main-branch merge, v2.0.0 release and update of the existing V2 deployment. This supersedes the earlier instruction to keep V2 off the primary branch. The repository previously had no `main` branch; the preserved legacy branches keep V1 available. Public Ansible installation examples pin the release tag instead of pointing to the legacy branch.

## 2026-10-29 — Use a real public demo in the README

**Decision:** Replace the generated README banner with an unmodified application screenshot showing 28 public websites, their real favicons, colourful category namespaces and the built-in pink dark theme. Capture only the viewport so more entries continue below the visible area. Capture it against an isolated demo database; retain no private deployment data in the image.

**Reason:** The user requested a colourful demo with public links and favicons, then asked for dark mode and enough links to overflow the screen, and removal of the generated image before the v2.0.0 release.

## 2026-10-29 — Ship a default app icon

**Decision:** Include a transparent, colourful bookmark app icon as a public asset and show it in the banner whenever no custom site logo is uploaded. Keep uploaded-logo precedence and restore the bundled icon after removing the upload. Preserve the original generated alpha channel and render both default and custom logos with their full aspect ratio. Keep the independently configurable browser-tab favicon unchanged.

**Reason:** The user requested a generated app icon as the default banner image in the v2.0.0 deployment. A frontend fallback works for both new and existing databases without overwriting branding or migrating settings. A browser regression exercises the bundled asset, a custom upload and removal back to the default.

## 2026-10-30 — Keep UI assets self-contained offline

**Decision:** Pin `@iconify-json/lucide` 1.2.149 (the current stable registry version checked on this date), explicitly bundle the complete collection on the server and statically referenced icons on the client, and disable Iconify API fallback. Resolve Inter from its installed npm package with remote font providers disabled. Keep errors for missing required fonts enabled. Compile the Docker build stage with networking disabled after dependency installation, and exercise the resulting image with `--network none` in CI.

**Reason:** Issue #34 reports missing UI icons and failed builds in labs without internet access. Reproduced v2.0.0's HTTP 500 icon response in a network-isolated container and its cold-cache build failure in a network namespace without connectivity. A warm font cache hid the build defect, so verification clears that cache. Runtime coverage includes navigation icons, dynamically selected Lucide names, local font bytes and a locally rejected unbundled collection. Browser coverage renders UI icons and loads Inter while rejecting external requests. The full collection preserves dynamic icon selection; existing device favicon, check, action and authentication targets retain their configured behavior.

The existing launcher regression reached the expected URL in CI but timed out waiting for a background JSON document's load event. Its destination is now a test-only HTML response. Native activation, destination URL, document title and opener isolation remain asserted. Modifier clicks use Playwright's click action at the same physical favicon/title coordinates so modifiers stay synchronized with its input/navigation lifecycle.

## 2026-10-31 — Explicit favicon sources and V1 tag columns

**Decision:** Add optional entry `faviconUrl` in expert options and `favicon_url` in Ansible. Accept HTTP(S) image URLs, paths relative to the primary HTTP(S) link and `{{host}}`; reject embedded credentials, other schemes and field/secret placeholders. Fetch the image directly with existing size/time/redirect/TLS limits and SVG sanitising. Preserve manual icon precedence. Keep automatic caching per origin and explicit caching per complete resolved image URL; persist source and mode for refresh. Include the attribute in managed ownership/check mode, history and backward-compatible backups. Resolve imported relative favicon references against `v1_url`; distinguish V1's own `img/icons` library from external device paths.

**Reason:** The user requested an expert override for devices with special icon paths and preservation of V1 favicon URLs. Sharing only an origin key would let one override replace another entry's image. Anonymous icon access must follow exact visible entry references, rather than hostname substring matching.

**Decision:** Add explicit `v1_import_tag_fields` mapping from `user1..8` to namespaces (empty means plain tags). Each trimmed non-empty cell becomes one tag; punctuation and internal spaces remain intact. Omit mapped columns from imported fields, reject overlap with secrets and merge tags across duplicate group copies. Do not infer meaning from hidden-column flags. Retain unused global field definitions when reimporting.

**Reason:** The user used hidden V1 user columns for tags. Other V1 installations use them for credentials, so only an explicit mapping changes their meaning. Whole-cell mapping avoids silently splitting meaningful values.

## 2026-10-31 — Toggle sidebar facets

**Decision:** Repeat selection removes all occurrences of that parsed facet, including duplicates and quoted values. Shift retains OR, Alt retains NOT, and switching positive/negative replaces the prior selection. Preserve remaining boolean groups. Keep selected facets at zero matches so they can be deselected.

**Reason:** The user's screenshot shows repeated identical group terms. Appending on every click prevents deselection and fills the query bar with duplicate chips.

## 2026-10-31 — Make admin actions recognisable

**Decision:** Use a shared admin file picker with an outlined Nuxt UI button, a hidden native input and an announced filename for tab icons, logos, library icons, backup files and CSV files. Add an explicit library icon upload button and refresh icon results after upload/deletion. Use consistent Nuxt UI buttons for backup/download/restore and CSV actions. Give delete actions a trash glyph and contextual accessible names. Use semantic error red for every destructive action, including removing custom branding and applying a restore; keep dry-run previews primary/neutral. Add a labelled X navigation button in every admin navbar that returns to `/`, available without opening the sidebar on narrow screens.

**Reason:** The user requested an audit of the whole admin panel after unstyled file inputs and text-only actions looked like plain text. Destructive actions must remain recognisable in light/dark modes and regardless of the configured accent. A shared navbar provides a predictable exit from every section. The existing file/API validation and permission checks continue to apply.

## 2026-10-31 — Render initial branding and portal media on the server

**Decision:** Initialise the portal from the original HTTP request in Nuxt-compatible server middleware. Resolve the actor once with the existing session/token/trusted-proxy checks, use the API's visibility/redaction services for the initial catalogue and entries, and transfer the selected state with per-request Nuxt `useState`. Reuse it on first hydration; subsequent navigation and sign-in/out still refresh normally. Share default-view selection between server and client, retain server-stored view/group/sidebar preferences, preload only the current banner image and emit the available image/mask URLs directly in the HTML. Keep media in their existing local endpoints with their own caching, and mark personalised HTML private/no-store. Update shared branding immediately after admin upload/removal so returning to the portal also uses the correct image. Format check tooltip timestamps consistently as ISO UTC.

**Reason:** The user reported the default banner icon flashing before the configured image. Branding and entries were only fetched in `onMounted`. The old theme request hook also passed a legacy Nitro H3 event to portable `nuxt/server` session helpers, which throws `NUXT_E8012` and silently falls back to the default theme. Moving to middleware defined with `defineEventHandler` from `nuxt/server` fixes that boundary. Resolving authentication on the original request avoids reinterpreting forwarded identity headers on an internal HTTP hop. Initial state contains the same redacted view models as the API, and is isolated between requests. Bitmap/SVG bytes stay separately cacheable instead of duplicating the image library in every HTML response. Images being discovered asynchronously on devices remain background work; initial rendering uses the available cache.

**Verification:** HTTP tests inspect initial HTML as admin, viewer and guest concurrently, including spoofed proxy headers and guessed/crafted views. Browser tests disable JavaScript in all three entry views and then block initial data endpoints during hydration, asserting valid custom/uploaded/Lucide images, no default-logo request and no hydration warnings. Existing live updates, launcher interactions and admin checks remain covered.

## 2026-10-31 — Optional V1 site branding and minor release

**Decision:** Add independent, default-off `v1_import_site_title` and `v1_import_site_claim` options to the HTTP import. Copy only present V1 `name`/`claim` keys through the new idempotent `site_branding` Ansible module, which supports check mode and patches only selected settings. Empty claims clear the claim; invalid titles or oversized strings fail before entry changes. Keep `v1_sync` compatible and expose the separate `v1_branding` result.

**Reason:** The user requested optional title/claim migration before merging the pending V2 fixes, publishing a GHCR image and replacing the existing local deployment. Logos, themes and visibility must survive a reimport. Publish these changes as `v2.1.0`; do not rewrite `v2.0.0` or alter the preserved legacy branches.

## 2026-11-01 — Reconcile missed entries after SSE reconnection

**Decision:** Reload the current filtered entries and tags on the server's `ready` event after an SSE error or an earlier successful handshake. This also covers a failed initial connection. Retain the SSR snapshot on the first healthy handshake to preserve the existing no-bootstrap-refetch behavior. Reuse the normal invalidation refresh so query/filter and open editor state stay intact; ordinary sign-in already reloads the catalogue.

**Reason:** The user requested a fresh bookmark list when reconnecting. EventSource retries the connection automatically, but the stream has no replay and the client previously ignored `ready`, so changes during an outage could remain invisible. The server subscribes before emitting `ready`, which supplies a suitable reconciliation point without timers or a new API. Browser regressions interrupt native EventSource connections, create a bookmark while disconnected and resume the real stream without sending another change event. They verify missed entry/tag catch-up, retained query/draft state and subsequent live edits in both established-drop and initial-failure cases. No production or MXL services are changed by the isolated tests.

## 2026-11-01 — Publish and deploy the reconnect correction as v2.1.1

**Decision:** Merge the tested reconnect fix and publish application/collection metadata as v2.1.1 through the existing gated multiarch GHCR release workflow. Keep existing data, keys and ingress during the home-lab V2 replacement. Validate the actual published image with a protected data copy before rollout and retain the previous v2.1.0 image/source and fresh backups.

**Reason:** The user explicitly requested merging, releasing and deploying PR #40. This is a client correction with no schema or Ansible module behavior changes. The MXL reference pipeline remains outside the deployment scope; retain and compare its container identities, versions and protected configuration fingerprints.

## 2026-11-01 — Automation and favicon feedback in v2.2.0

**Decision:** Implement both user-supplied MXL feedback packages, including optional
session credentials, branding file uploads and inline overrides, as one compatible
app/collection release. The user explicitly authorised implementation, tests,
release and home-lab rollout, and requested an English reply here for forwarding.

**Details:** Environment-managed tokens have a separate unique marker, independent
of their display name, and reconcile on every startup. Scope-owned global tabs
use explicit scope/external keys; never adopt manual tabs by name. Keep the public
shared-tab default false and apply it only on creation. Resolve uploaded names to
stable IDs before comparison/storage. Compare image hashes after sanitising;
version media URLs by content and invalidate entry views through SSE. Reject
conflicting explicit global tag labels atomically within a bulk sync; omitted
labels preserve state. Keep the last good favicon while retrying failures after
5 minutes, 1 hour and then every 6 hours with a separate minute scheduler and four
concurrent jobs. Decode inline images locally, use their own MIME type, keep strict
SVG sanitising, try alternative candidates and rank Safari masks last. Check mode
changes no managed resources; ordinary authentication telemetry is allowed.

**Reason:** Eliminate per-run token churn, raw automation API calls and inline-icon
workarounds while preserving existing playbooks, permissions and private tabs.
Headlamp v0.45.0 advertises a Safari mask SVG containing a DOCTYPE; selecting only
that SVG and rejecting its declaration prevented otherwise valid PNG/ICO fallbacks.

## 2026-11-01 — Stop the 2.2.0 candidate and publish corrected v2.2.1

**Decision:** Keep secret-backed link templates unresolved for all automatic
favicon work, including manual refresh and periodic retry. Do not decrypt secret
fields when deriving discovery sources. Explicit public favicon overrides remain
possible. A regression checks the network requests and stored cache metadata.

**Reason:** Retaining the resolved page URL for retry could otherwise persist a
secret placeholder value in plain text. Final review caught this before the home
rollout. Stop the 2.2.0 publishing workflow, retain its immutable source tag, and
publish the complete app/collection as 2.2.1 after revalidation. The home deployment
remains on 2.1.1 until that corrected release is verified.

## 2026-11-01 — Native multiarch release builds

**Decision:** Build AMD64 and ARM64 on native GitHub runners, run both offline
container smoke checks against each published digest, and publish shared version
aliases only after both pass. Permit manual rebuilding of an existing immutable
tag, validating app/collection versions and running all CI checks against its
exact source commit. Keep the v2.2.1 source tag unchanged.

**Reason:** Two release attempts stalled during ARM64 client bundling under QEMU,
while the AMD64 build and all verification jobs completed. Native builders avoid
that observed failure and also verify ARM64 runtime behaviour before publication.
This workflow-only repair does not change the released application or collection.

## 2026-11-01 — Bounded streaming favicon page discovery

**Decision:** Read non-image discovery pages incrementally through the closing
head tag or 256 KiB, close the response and parse complete links from that prefix.
Track comments, quoted attributes and raw-text tags across chunks so embedded
closing-head text cannot terminate the scan. Keep full-image and manifest size
limits, redirects, timeouts, TLS behaviour and sanitising unchanged. Ship the app
and collection together as 2.2.2 and verify the published image before the
authorised home-lab replacement.

**Reason:** MXL reported self-contained mixer/monitor HTML pages around 700 KiB
with inline icons near byte 300. The previous full-response read applied the
512 KiB image cap before parsing, discarded the early link and fell through to
a missing ICO. Bounded prefix discovery fixes this without increasing the
image-size limit or downloading the whole JavaScript bundle.

## 2026-11-03 — Supplied device images and explicit browser probes

**Decision:** Store supplied favicons in the existing URL/origin slot, preserve
`iconRef`, record source/actor/time, audit/SSE mutations and retain bytes in both
backup restore modes. Pin supplied images until explicit replacement/removal:
even a later successful server retry cannot replace them. Shared slots affect
all references. Skip orphan cache rows during background retry but retain them
for backup. Prioritise queued user/sync work without aborting in-flight requests.
Pause three consecutive permanent DNS/404/410 failures; manual refresh can retry.

**Reason:** The server may never reach a device HTTP interface, and supplied
images may be the only recoverable copy. Silently overwriting or pruning them
would lose deliberate migration data. Foreground priority prevents a startup
backlog from delaying editor work.

**Decision:** Supply via local files or a reachable Ansible execution host;
V1 downloads remain on the controller while API calls may be delegated. Do not
attempt cross-origin browser byte upload without device CORS support. Offer
optional browser-direct images and an explicit image check, defaulting to the
live device favicon rather than cached bytes. The server image executor performs
a bounded GET and validates the image. Non-image responses count as down.

**Reason:** Browser image display does not grant byte access. Mixed-content/TLS
behaviour varies: real trusted-HTTPS tests loaded an HTTP IP image in Chromium
153/156 but upgraded it to HTTPS in Firefox 155. Keep that limitation visible,
retain browser protections, and allow only configured visible image origins in
CSP. Controller-supplied images and server ICMP checks are the dependable option
where that matches network access.

**Decision:** Preserve legacy Ansible field `value` and its conservative initial
redaction, then release only known public field values from result masking after
metadata lookup. Add explicit `secret_value`, always redacted. Unknown/secret
legacy values remain protected, including metadata failures.

**Reason:** This fixes short public values masking unrelated result names while
preserving existing secret arguments and their invocation/error privacy.

## 2026-11-06 — Opt-in document OIDC and server-authoritative identity

**Decision:** Ship `OIDC_AUTO_LOGIN=false`, a 3600-second retry default and a
configurable OpenID label. Only anonymous GET document navigations carrying both
fetch-metadata headers may start automatically. Tokens/API/assets/health/metrics
and clients without those headers remain unaffected. Use top-level `prompt=none`
with state/S256 PKCE; fresh discovery at start detects outages despite previous
metadata caching. Keep TLS verification and validate token signatures/claims.
Provider operations time out after ten seconds; transactions expire after ten
minutes. Store only the validated return path in the sealed transaction.

**Reason:** Managed browsers can reuse an upstream session before anonymous SSR,
while machine clients retain their existing protocol. Silent failure must return
to public viewing without prompting or looping. Failure suppression is HttpOnly
and follows session cookie policy; sign-out suppression is session-only. Successful
explicit sign-in clears it. Failed interactive attempts also set temporary
suppression, so their one-time readable error is not immediately replaced by an
automatic attempt. Log bounded reason/codes, never raw callback/provider bodies.

**Decision:** Bound return paths to 2048 UTF-8 bytes so the existing sealed cookie
fits the browser's 4 KiB limit; reject oversized explicit requests. An automatic
request with an oversized/invalid return URL signs in with `/` as its return path.
Reject encoded controls/backslashes/network paths and OIDC endpoint loops.
Persist nullable display name from `name`, refresh it and the mapped role at every
OIDC sign-in, include it in both backup restore modes, and present the server's
actual actor/method/role. Keep canonical user names and existing API fields.

**Reason:** Avoid raw oversized-session errors and open redirects while preserving
existing sessions and local break-glass access. Provider-managed roles need an
explicit admin explanation; a display label must never become an authority source.

## 2026-11-06 — Namespace facets and single-selection switching (issue #46)

**Decision:** Compute optional facet counts on the server using the same SQL
visibility and field-search predicates as entries. Seed them in SSR and return
with the entry request. For simple raw AND terms, remove that namespace's own
terms and keep the other user terms plus the saved tab's query. Typed OR or
parentheses retain filtered counts. Do not send an unfiltered catalogue to the
client or infer hidden labels. Ignore stale entry/facet responses together.

**Reason:** Client counts from already filtered entries hide peer groups; a second
full catalogue would duplicate data and risk inconsistent role filtering. Keeping
tab constraints separate preserves existing tab/query-chip/URL semantics.

**Decision:** A plain sidebar click replaces exactly one selected value in that
namespace, or removes the clicked selection. Existing Shift-OR and Alt-NOT toggles
are unchanged. Multiple selections remain multi-select. Preserve the remaining
boolean expression, show selected values first, and share behaviour across both
sidebars including plain tags and state. Counts for simple state facets use actual
state predicates; complex typed queries retain their previous aggregate counts.

## 2026-11-06 — Restricted-network follow-up (2.4.2)

Use the same browser-compatible image Accept value in Python downloads and
server image requests. Preferred MIME types reflect the supported image formats,
followed by image and general wildcard fallbacks. Decode unsolicited gzip/deflate before validation, with
wire/decoded layer limits; preserve bounded decoded-head scanning. Python also
accepts legacy raw deflate. Proxy handling remains enabled by default; an
explicit favicon-only bypass avoids pretending urllib supports CIDR no_proxy.
Skip generated checks for loopback entry hosts without altering imported links.
Per-column minimum roles are explicit, validated and default to Viewer.

Supplied-slot failures keep successful diagnostics and provenance, changing only
attempt time; repair old error states in the additive migration. Do not discard
supplied bytes or resume background refresh implicitly.

Use never-run/oldest-first scheduling with immediate refill and fresh DB snapshots.
A five-second tick discovers new work, while actual completion controls throughput.
Expose capacity/overdue gauges and a rate-limited warning rather than silently
increasing concurrency. Timeouts still consume capacity.

Store the latest verified role-claim diagnostics as a nullable user JSON column,
backed up with default-null compatibility. Expose it only to admins. Log unmapped
verified issuer/subject/claim values, never tokens; bound diagnostic output while
mapping the full claim. Distinguish a Viewer mapping from the Viewer fallback.

Ansible option `version_added` metadata accepts major/minor releases only. The
patch-added proxy option is dated precisely in the 2.4.2 changelog and prose,
without an inaccurate option-level version annotation. The collection's actual
release remains 2.4.2 as requested.

## 2026-11-06 — Pin the release test/build environment

Pin GitHub-hosted x64 CI/build jobs to Ubuntu 24.04, matching the existing ARM64
runner family, during the ubuntu-latest migration to 26.04. Logs showed unusually
slow browser-dependency downloads on the moving label. Both systems are supported;
this is a reproducibility choice, not a bypass of failing assertions. Test counts,
permissions, native image smokes and offline compile checks stay unchanged.

The workflow-dispatch release path can rebuild the existing immutable v2.4.2 tag
using this updated infrastructure. Its source job still resolves/checks that tag,
passes the exact SHA to every checkout and verifies app/collection versions.
The application source/tag and collection archive remain unchanged. This
infrastructure-only commit does not change product behaviour or its version.

## 2026-12-04 — Filter pills inside the query bar

**Context:** The query bar repeated every term of the query as a chip on a second
line, so a sidebar filter appeared twice and the bar doubled in height. Users
asked for the filters as pills in the bar itself, with a small × to remove them.

**Decision:** In a simple query (terms joined by AND) the filter terms (tags,
`state:`, `is:`, `has:`, also negated) are pills inside the bar, before the input;
words and phrases stay in the input. A typed filter becomes a pill when it is
finished (space at the end, Enter, a suggestion, or leaving the bar), not while it
is being typed. Backspace in the empty input turns the last pill back into text.
Pills use the sidebar's names, with the query term as tooltip. A query with OR or
parentheses is shown as plain text without pills, because a row of pills cannot
show its grouping; its terms are removed by editing the text.

The query is still one string: the URL, saved tabs, the API and Ansible are
unchanged. Inside a simple query the order of terms has no meaning, so the bar
writes pills first and free text after them.

**Reason:** One line and no duplicates, while power users keep the full language.

## 2026-11-29 — Portal feedback: stable sidebar, reordering, editing managed entries

**Decision:** Sidebar values keep a fixed alphabetical order (natural number order)
instead of moving selected values first, which 2.4.0 introduced for #46. Values that
belong to entries of the current tab stay listed with 0 while other filters exclude
them, and Online/Offline stay listed while the tab has checks. The server adds
`available: {tags, checks}` to the facets, computed from the tab query with the same
visibility rules, so the client needs no unfiltered catalogue and tags without any
visible entry stay hidden. Manual tag ordering would need a schema change and is not
part of this change.

**Reason:** Users found rows that move or disappear while filtering harder to use
than a stable list; the one-click switching of #46 is kept.

**Decision:** Reordering uses a drag handle in every view (list rows included) and
writes only the entries whose position changed, reusing the sort values the visible
entries already hold. A failed write shows a message instead of failing silently.
The handle is muted with a reason while a column sort is active or the entry's sort
is managed by a scope. A scope sync that no longer sends an attribute now releases
it (managed paths are compared, not only values), so an import can hand the order
over to editors.

A drop is local to the rendered group, even when an entry appears in several
groups. Manual order is the third step in the column header's ascending,
descending and manual cycle.

**Decision:** Managed text inputs in the entry editor are read-only rather than
disabled, so values can be selected and copied, and a link can be duplicated into a
new editable link. Link cards are dragged by a handle so text selection inside them
works. Managed links retain their stored sort values. When no integer slot is
available, equal sort values retain the order submitted by the editor.

**Decision:** On devices with a fine pointer the query bar is focused after the
page loads. Until the visitor types or leaves it, Shift+E keeps toggling edit mode,
so the existing shortcut still works right after loading.

**Decision:** A `sign_in_hint` setting (at most 300 characters, empty by default)
is shown next to the Sign in button to visitors who are not signed in, for example
to say which fields need a sign-in. It is an ordinary database setting, so backups
carry it without a migration.
On narrow screens the hint and Sign in button share a row below the branding.

## 2026-12-05 — Query completion and preserving typed expressions

The query editor checks that each scanned pill matches a whole term in the
parsed expression. It keeps the original text when it cannot split the query
safely, including chained negations. Removing the last pill also removes an
explicit connector that linked it to the draft. The URL and the server still
use the same query language.

Completion uses the token at the caret. Plain status words suggest the
corresponding `state:` filter. `AND` and `OR` require a complete left expression
in the current group, and `NOT` can introduce a term. Up and Down move the
highlight, and Tab and Enter accept the highlighted suggestion while
the list is open. Escape dismisses it so a user can search for the literal
word. Horizontal arrow keys edit the query while its input has focus.

## 2026-12-05 — Keep Space for typing (2.6.1)

Space inserts a separator in the query input. Accepting suggestions with
Space turned ordinary phrases such as `on air` into filters while typing.
Namespaced suggestions now match tag values and display labels, making
overlap with entry names more common. Tab can accept the first suggestion.
Enter accepts only after Up or Down has highlighted one, preserving the
usual query and launcher behaviour for an ordinary search.
