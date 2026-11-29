# Configuration

The server reads these variables from the environment. A blank value is treated as unset. Ansible clients use `BOOKMARKS_API_URL` and `BOOKMARKS_API_TOKEN`, which the server does not read.

| Variable                      | Default                                                                  | Purpose                                                                                                  |
| ----------------------------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `BOOKMARK_SECRET_KEY`         | required                                                                 | Standard Base64 that decodes to 32 bytes. Seals session cookies and encrypts secret fields.              |
| `DATABASE_PATH`               | `/data/bookmark.db` in the image, `./data/bookmark.db` in `.env.example` | SQLite file. The parent directory is created.                                                            |
| `MIGRATIONS_FOLDER`           | `drizzle` under the working directory, `/app/drizzle` in the image       | Drizzle migration directory.                                                                             |
| `ADMIN_USERNAME`              | unset                                                                    | Bootstrap admin username. Used only when both this and the password are set and the user does not exist. |
| `ADMIN_PASSWORD`              | unset                                                                    | Bootstrap admin password. At least 8 characters. The account is break-glass.                             |
| `LOCAL_LOGIN_ENABLED`         | `true`                                                                   | When `false`, only break-glass users can use password login.                                             |
| `SESSION_COOKIE_SECURE`       | `false`                                                                  | Set `true` behind HTTPS so the session cookie is marked Secure.                                          |
| `OIDC_DISCOVERY_URL`          | unset                                                                    | OIDC discovery URL. All four OIDC values are required to enable it.                                      |
| `OIDC_CLIENT_ID`              | unset                                                                    | OIDC client id.                                                                                          |
| `OIDC_CLIENT_SECRET`          | unset                                                                    | OIDC client secret.                                                                                      |
| `OIDC_REDIRECT_URI`           | unset                                                                    | OIDC redirect URI, for example `https://bookmarks.example.com/api/v1/auth/oidc/callback`.                |
| `OIDC_ROLE_CLAIM`             | `roles`                                                                  | Claim that contains role values.                                                                         |
| `OIDC_ROLE_MAPPING`           | `{}`                                                                     | JSON object of claim value to `viewer`, `editor`, or `admin`. Unmapped users become viewers.             |
| `AUTH_TRUSTED_HEADER_ENABLED` | `false`                                                                  | Accept identity headers from a reverse proxy.                                                            |
| `AUTH_TRUSTED_PROXIES`        | empty                                                                    | Comma-separated CIDRs. Headers from any other peer are ignored.                                          |
| `AUTH_USER_HEADER`            | `Remote-User`                                                            | Username header.                                                                                         |
| `AUTH_EMAIL_HEADER`           | unset                                                                    | Optional email header.                                                                                   |
| `AUTH_GROUPS_HEADER`          | unset                                                                    | Optional groups header.                                                                                  |
| `AUTH_GROUP_ROLE_MAPPING`     | `{}`                                                                     | JSON object of group name to `viewer`, `editor`, or `admin`.                                             |
| `AUDIT_RETENTION_DAYS`        | `365`                                                                    | Delete audit rows older than this many days on startup. `0` keeps them.                                  |
| `METRICS_TOKEN`               | empty                                                                    | Bearer token required by `GET /metrics`. Empty leaves metrics open.                                      |
| `CHECK_MIN_INTERVAL_SECONDS`  | `15`                                                                     | Fastest interval for a server or browser check.                                                          |
| `CHECK_CONCURRENCY`           | `4`                                                                      | How many server checks may run at once.                                                                  |
| `ACTION_RATE_LIMIT`           | `30`                                                                     | Action executions allowed per user in the rate window.                                                   |
| `ACTION_RATE_WINDOW_MS`       | `900000`                                                                 | Rate window in milliseconds.                                                                             |
| `FAVICON_TIMEOUT_MS`          | `5000`                                                                   | Favicon fetch timeout.                                                                                   |
| `FAVICON_MAX_BYTES`           | `524288`                                                                 | Largest favicon that is stored.                                                                          |
| `BOOKMARK_FAVICON_FETCH`      | enabled                                                                  | Set `0` to skip automatic favicon fetches.                                                               |
| `BOOKMARK_MONITORS`           | enabled                                                                  | Set `0` to skip the server check scheduler.                                                              |
| `LUCIDE_ICONS_DIR`            | the installed `lucide-static` icons directory                            | Override the Lucide SVG directory.                                                                       |

`pnpm seed:demo` writes a local studio catalogue. It uses `DATABASE_PATH` when that variable is set, and otherwise `data/bookmark-demo.db`. Running it again replaces the previous demo entries and tabs.

Favicon TLS verification, the favicon refresh period, the site title, the claim, the sign-in hint (a short text shown next to the Sign in button to visitors who are not signed in), and whether the All tab is public are admin settings stored in the database, not environment variables. The same settings hold the accent preset, custom accent hex, neutral palette (`slate`, `gray`, `zinc`, `neutral`, `stone`), the default colour mode (`system`, `light`, or `dark`), and the page background (`gradient`, `tint`, or `plain`, painted on the banner). The logo may be PNG, JPEG, WebP, or a sanitised SVG, up to 1 MB. A signed-in user can override the colour mode, the view mode of each tab, whether the filter panel is open, and the tile size (`regular` or `large`). Anonymous visitors keep colour mode and view mode in the `bp-color-mode` and `bp-theme` cookies, and the filter panel in `bp-facets`. Edit mode is kept in `sessionStorage` for the browser tab and is not a server preference. The browser-tab icon is the accent bookmark glyph, or a PNG/WebP uploaded next to the logo.

## Persistent automation authentication

`ADMIN_API_TOKEN` optionally supplies an admin-scoped token named `bootstrap`,
without expiry. Generate a new secret with 32 random bytes:

```sh
node -e "console.log('bp_' + require('crypto').randomBytes(32).toString('base64url'))"
```

The value must have a `bp_` prefix and at least 43 Base64url characters. Set
`ADMIN_API_TOKEN_FILE` instead to read it from a mounted secret file; do not set
both. Only its hash is stored. On **every startup**, unchanged configuration is a
no-op, a changed value invalidates the previous managed secret, and an unset
value removes that managed token. User-created tokens, even those also named
`bootstrap`, remain untouched. `ADMIN_USERNAME` selects an existing admin owner;
without it, a break-glass admin is selected. Startup fails if no suitable admin
exists. User role restrictions continue to apply. Existing databases/accounts
are supported; token reconciliation does not depend on first-time user creation.

Ansible can instead use `BOOKMARKS_USERNAME`/`BOOKMARKS_PASSWORD` for a local
session. See [Ansible connection options](ansible.md#automation-additions-in-221).

## Shared-tab visibility

The database setting `shared_tabs_public_by_default` (API:
`sharedTabsPublicByDefault`) defaults to **false**. When enabled it affects only
new global/shared tabs whose visibility was omitted. It never publishes personal
or existing private tabs. Explicit private visibility wins. `all_tab_public`
remains independent; enabling All does not automatically change this default.

## Favicon discovery and retries

For discovery pages, the response is read incrementally until the closing
`</head>` tag or **256 KiB (262144 bytes)**, whichever comes first. The connection
is then closed and complete icon links in that prefix are used, even when the
full page is much larger. Closing-head text inside comments, quoted attributes,
scripts, styles and titles does not end the scan. This fixed HTML scan limit is
independent of `FAVICON_MAX_BYTES`: fetched images, explicit image overrides and
manifests retain their existing full-response size checks. Image responses from
the page URL also retain the image limit. Timeout, redirect and TLS checks still
apply.

Inline `data:image/...` favicons support SVG, PNG, WebP and ICO
(`image/x-icon`/`image/vnd.microsoft.icon`), percent encoding and standard Base64.
The URI's media type determines how it is handled, regardless of HTML `type` or
file extension. Decode locally, validate bytes, enforce `FAVICON_MAX_BYTES` and
apply the same SVG sanitiser as uploaded icons. External SVG references, scripts
and event handlers remain forbidden or removed; DTD declarations remain rejected.
Inline data is also accepted in the expert entry override.

Discovery tries ordinary SVG icons first, then raster icons from largest to
smallest. Safari mask icons have lower priority than normal icons. Failed linked
candidates are followed by manifest candidates and finally `/favicon.ico`.
HTML responses disguised as images are rejected. At most 32 candidates per list
are attempted; requests retain the configured timeout/size/redirect/TLS limits.
Four discovery jobs may run concurrently.

Successful fetches retain `favicon_refresh_days` (default 7). Failures retry after
5 minutes, 1 hour, then every 6 hours until successful; retry count and attempt
time survive restarts. A separate minute scheduler checks due work, even with
`BOOKMARK_MONITORS=0`; `BOOKMARK_FAVICON_FETCH=0` disables fetching and its scheduler.
Refresh preserves the last good bytes while exposing the latest error. Images
use content-versioned URLs and ETags. Completion invalidates open clients through
SSE. Editors see failures in the entry drawer; admins see them in the icon library
and can choose **Refresh missing favicons**. Manual refresh bypasses backoff and
uses the same bounded queue.

Automatic favicon work never resolves links containing secret-field placeholders.
Those links remain behind explicit reveal. Configure a separate public favicon
override if such an entry needs an image. Secret values cannot enter stored retry
sources through background link resolution.

## Devices reachable only from users or automation hosts (2.3.0)

Prefer **supplied favicons** when the portal cannot reach a device over HTTP(S).
The entry editor accepts a local image file; `entry_favicon` or the opt-in V1
role downloads on a reachable automation host. Bytes are validated and SVGs
sanitised using the same `FAVICON_MAX_BYTES` limit as discovery. Images and their
source, supplying actor and timestamp are included in backups, including merge
restore. The entry's selected icon still takes priority.

Supplied images are pinned: automatic retry skips them and even a successful
manual server refresh keeps their bytes and provenance. Failed refreshes retain
them too. **Remove supplied image** (or DELETE on the favicon endpoint) restores
discovery. Cache slots are shared by the resolved explicit favicon URL, or by
primary-link origin when there is no override; supply/removal affects other
entries using that same slot. Changing the URL selects another slot. Unreferenced
slots are skipped by background retries but retained in backups, because supplied
bytes cannot necessarily be downloaded again.

Foreground editor/sync work takes priority over queued background retries;
running requests are allowed to finish, with four jobs at most. Three consecutive
permanent failures (DNS ENOTFOUND or final 404/410) pause automatic retries.
Temporary failures keep the 5-minute, 1-hour, 6-hour backoff. Manual refresh bypasses
a pause/backoff; a successful fetch clears it. Diagnostics show the last failure
and paused state. An entry/link change that selects a different slot starts fresh.

The admin setting `browser_favicons` (API `browserFavicons`) defaults to **false**.
If enabled and no selected/cached icon is available, the browser displays the
explicit HTTP(S) favicon URL, otherwise the primary origin's `/favicon.ico`.
Image errors fall back to the letter avatar. This does not copy bytes into the
cache: cross-origin images without CORS cannot be read or uploaded by JavaScript.
An inline data override continues to use server validation/discovery.

CSP `img-src` permits only origins derived from entries visible to the current
visitor, plus their HTTPS counterparts for browser upgrades. Configured client
image checks independently add their visible target origins, even with display
fallback off. Otherwise `img-src` stays `'self' data:`. Reload after adding a new
device origin or signing in to obtain the document's current allowlist; saving
the admin toggle reloads automatically. Proxy CSP can further restrict requests.

### HTTPS portal compatibility

Real trusted-HTTPS tests on 2026-11-03 used a non-loopback HTTP IP image target,
without disabling browser security or ignoring certificate errors:

| Target from an HTTPS portal               | Chromium 153 / 156                                   | Firefox 155                                          |
| ----------------------------------------- | ---------------------------------------------------- | ---------------------------------------------------- |
| HTTP image on an IP address               | Loads, with a mixed-content warning                  | Upgrades to HTTPS; fails against an HTTP-only device |
| HTTP image on a hostname                  | Upgrades to HTTPS; fails against an HTTP-only device | Upgrades to HTTPS; fails against an HTTP-only device |
| HTTPS image with an untrusted certificate | Fails                                                | Fails                                                |
| Valid trusted HTTPS image                 | Loads                                                | Loads                                                |

Localhost portals have special treatment and are not a valid test of a deployed
HTTPS portal. Browser versions, enterprise policy and local-network permission
prompts can change these results. Do not promise portable HTTP-IP support or
relax TLS/mixed-content protections. Install the device CA or use supplied images
for dependable display. The [Mixed Content standard](https://www.w3.org/TR/mixed-content/)
and [MDN guidance](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Mixed_content)
also describe restrictions; the table records actual browser tests, not a
cross-browser guarantee. See [image checks](checks-and-actions.md#image-checks).

## Automatic OIDC sign-in and account identity (2.4.0)

| Variable                        | Default  | Behaviour                                                                     |
| ------------------------------- | -------- | ----------------------------------------------------------------------------- |
| `OIDC_AUTO_LOGIN`               | `false`  | Enable server-side silent sign-in only when all OIDC configuration is present |
| `OIDC_AUTO_LOGIN_RETRY_SECONDS` | `3600`   | Failed-attempt suppression duration, integer 1–2592000 seconds                |
| `OIDC_PROVIDER_NAME`            | `OpenID` | Provider label in sign-in/account/error UI, one line of at most 80 characters |

Automatic sign-in applies only to a GET document navigation carrying both
`Sec-Fetch-Mode: navigate` and `Sec-Fetch-Dest: document`, with an anonymous actor,
no Authorization header and no `bp-oidc-auto` cookie. It runs before rendering.
API, assets, health, metrics, non-document requests, curl/Ansible/monitoring and
signed-in/token/trusted-header actors keep their existing behaviour. No iframe,
third-party JavaScript, polling or additional identity service is introduced.

The app redirects to its own OIDC start endpoint, which uses state and S256 PKCE
with `prompt=none`, then returns to the stored path. Discovery is refreshed at
start even if metadata was cached, so an unavailable provider can fall back.
Discovery, token and JWKS requests have a 10-second timeout and retain TLS checks;
ID token signatures, issuer/audience/expiry and state/PKCE are validated. Only
the configured provider's discovery/endpoints are contacted. Transactions expire
after ten minutes. Return paths must start with `/`, remain on this origin, and
contain no controls, backslashes, network-path references or OIDC endpoint loops.
At most 2048 UTF-8 bytes fit the sealed session transaction; explicit oversized
paths are rejected and automatic navigation falls back to `/` for an oversized
or invalid URL rather than creating an unusable cookie.

A failed silent attempt clears its transaction and returns to public viewing
without an error banner. `bp-oidc-auto` suppresses attempts for the configured
retry duration. It is HttpOnly, SameSite=Lax, Path=/, and has the same Secure flag
as the session (`SESSION_COOKIE_SECURE`). Sign out sets a session-only suppression
cookie, preventing immediate sign-in until explicit sign-in or browser-session
end. Browser session restoration can retain session cookies. Interactive start
clears suppression; successful provider/local sign-in removes it. Failed
interactive sign-in also suppresses retries so its readable one-time error banner
can be shown. Raw provider descriptions/tokens are never rendered or logged;
server info logs contain a bounded reason/code. Normal seven-day session expiry
permits a new silent attempt on the next navigation.

The sign-in dialog presents the configured provider as a full-width primary
button. The local form remains below; when local login is disabled, **Emergency
local sign-in** still opens it for designated break-glass accounts. An account
menu header shows the server's display name, canonical user name/e-mail, effective
role and sign-in method. The OIDC `name` claim is refreshed at every sign-in,
stored in nullable `users.display_name` and included in backups. Missing names
fall back to the user name. Older archives restore with a null display name.
Provider roles are mapped again at each sign-in; the admin list explains their
provider ownership. Local/header sign-ins retain their existing role enforcement.

## Restricted-network transport and check capacity (2.4.2)

Favicon images and server image checks send a browser-like image Accept header
with a `*/*` fallback. Discovery pages additionally accept HTML. The bounded HTTP
client decodes gzip/deflate from `Content-Encoding`, including unsolicited
compression, before image validation or head scanning. Full responses enforce
limits on wire bytes and decoded bytes at each layer; malformed/truncated or
unsupported encodings fail safely. HTML discovery still reads only the decoded
head or 256 KiB prefix. Images retain `FAVICON_MAX_BYTES`, SVG sanitising, timeout,
redirect and TLS settings. Only configured targets/redirects are contacted.

Supplying an image pins successful diagnostics as well as bytes/provenance.
A late failed fetch records its attempt time without marking supplied pixels as
failed. The migration also repairs existing supplied-slot error states without
changing bytes or provenance. Explicit removal resumes normal discovery.

`CHECK_CONCURRENCY` defaults to 4 and `CHECK_MIN_INTERVAL_SECONDS` to 15; both use
positive integers. Server checks run never-run/oldest first and refill freed slots
immediately. Capacity is limited by latency/timeouts, rather than four starts per
five-second sweep. Watch the overdue gauges and rate-limited warning naming
`CHECK_CONCURRENCY`; see [capacity guidance](checks-and-actions.md#server-check-capacity-and-fairness-242).

Verified OIDC role diagnostics are saved per user and exposed only in Admin Users
and its admin-only API, not public auth options or the current-actor payload.
No raw token is logged or stored. See [Entra role Values](auth-entra.md#app-roles-map-the-value-from-the-id-token).
