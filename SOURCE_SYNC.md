# Source synchronization

Reviewed on 2026-12-10 against getmcpads gateway revision `c1b22d03`. Previous review: 2026-10-23 against `3e1c2c8`.

## Synchronized in 1.1.0

- `account-stats.ts`: account-level stats beyond spend read by campaign and added up, in `snapchat_get_insights`.
- `snapchat_delete_campaign`, `snapchat_delete_adsquad` and `snapchat_delete_ad`.
- `client.ts`: the HTTP 429 refusal reported as not applied when no write of the call was sent, any coded single-create refusal below HTTP 500, and coded 4xx media upload refusals.
- Plain emails and phones in `snapchat_update_audience_users`, normalized and hashed locally.
- The public profile required on `PREVIEW` creatives, GUID acceptance for entity IDs, and the guide and description texts.
- The matching gateway tests, ported to `test/unit/snapchat-sync.test.ts`.

Not ported from this range: the entity attributes joined to hosted reports, the creative `format` used by hosted gallery cards, the frozen-upload and Launcher changes (copies, parallel steps, 9:16 checks before approval) and the dashboard formats. All are hosted only.

## Synchronized in 1.0.0

- Every native Snapchat tool of the gateway except the four frozen-file uploads: 21 reads and 25 writes at the time, with the gateway's names, parameters and write flags.
- `client.ts`: native request handling, HTTP 200 error bodies, per-item `sub_request_status` failures, the explicit single-create rejection (then `E1008`, `E2002`, `E2652`) and account-scoped entity reads.
- `validation.ts`: schedule, micro-currency budget, Smart Budgets, interaction zone CTA and creative profile checks, and the readback receipt after every write.
- `catalog.ts`: the curated metrics and dimensions, now served as the `snapchat://reporting-fields` resource.
- `gallery.ts`: the native creative resolution behind `snapchat_list_ad_creatives`, minus the fields used only by the hosted gallery.
- `rename.ts` and `native-receipt.ts`: the rename preview and the receipt comparison.
- The `snapchat://guide` resource, rewritten for a local server.

## Stays hosted

- `frozen-upload.ts` and `crypto.ts`: `snapchat_prepare_frozen_upload`, `snapchat_upload_frozen_part`, `snapchat_finalize_frozen_upload` and `snapchat_upload_frozen_image` read files from the hosted Launcher storage with signed, encrypted receipts. The gateway's native upload takes base64 bytes and fetches no URL, so no local-file or URL upload replaces them. The base64 direct upload and the multipart upload tools cover the same Snap endpoints.
- `alert-catalog.ts`, `report.ts` and `launcher/snapchat.ts`: alerts, hosted report aggregation, entity attributes joined to reports and Launcher plan checks.
- `gallery.ts` creative `format`, which only labels hosted gallery cards.
- Billing, plans, workspaces, stored account selection, token storage, client memory, MCP Apps UI, Google Sheets exports and the discovery meta-tools.

## Standalone changes

- Credentials come from `SNAPCHAT_ADS_` environment variables, validated at startup. Renewed tokens stay in memory; the gateway persisted them.
- `SNAPCHAT_ADS_ACCOUNT_IDS` is enforced before every request, in the tool layer and again in the client for any `/adaccounts/{id}` path.
- Every request uses `redirect: "error"`, a timeout and a 16 MB response bound. Entity IDs read from Snap are validated before they enter a path.
- List tools add `next_cursor`, parsed from Snap's `paging.next_link`. Insights add `partial: true` when Snap returned another page.
- `snapchat_list_ad_creatives` reads ads one by one rather than in parallel, to stay within Snap's rate limits.
- Error messages are written for a local user, and an uncertain write outcome says to read the entity before any retry.
- A rate-limited call returns its `retryAt` in the result only; the hosted `_meta` hint for the Launcher is not sent.

Validation uses synthetic data and a mocked `fetch`. No live advertising account is read or changed by the test suite. The generated `server-card.json` is the source of truth for this revision's tool schemas.

Maintainer: the getmcpads team. Contact: hello@getmcpads.com.
