# Changelog

## 1.1.0 - 2026-12-10 - Account stats, deletes and rate limits
- `snapchat_get_insights` at ad account level reads every field beyond `spend` by campaign and adds the campaigns up, because Snap answers an ad account's own stats with spend only. The answer keeps the account shape and says so in `accountStats`. Reach, frequency, costs per unit and rates cannot be added: they come back null and are listed in `notAvailable`.
- Add `snapchat_delete_campaign`, `snapchat_delete_adsquad` and `snapchat_delete_ad`. Each reads the entity, previews, sends `DELETE` only with `confirm: true`, then reads it back to confirm the deletion.
- A call that Snap refuses with HTTP 429 before any of its writes was sent is reported with `applied: false`, `outcome: "rate_limited"` and `retryAt`.
- Any coded validation refusal of a single create, such as `E21005`, is reported as rejected and not applied, unless Snap answered with a server error. A coded 4xx refusal of a media upload, such as `E2601`, is reported the same way.
- `snapchat_update_audience_users` accepts plain `emails` or `phones`. The server normalizes and hashes them with SHA-256 before upload and never returns them. `schema` is now needed only with `hashes`.
- A `PREVIEW` creative now needs `profile_properties.profile_id` too, as Snap requires for Story previews.
- Entity UUID parameters accept any well-formed GUID again, as they did before the Zod 4 update.
- The setup guide describes the Story preview requirements and plain customer-list identifiers, and `snapchat_create_segment` describes the audiences it creates.
- Update the lockfile to `hono` 4.13.24, `@hono/node-server` 2.1.11 and `cross-spawn` 7.1.2, which fix the advisories GHSA-ghv9-86vm-4v8m, GHSA-jpvv-r467-5p4w and GHSA-4m76-xfj5-7975 among others. `npm audit --omit=dev` reports no vulnerability again.

## 1.0.2 - 2026-11-08 - Maintainer metadata update
- List the getmcpads team as maintainer in `package.json`, the README and `SOURCE_SYNC.md`.
- No change to tools, parameters, descriptions or runtime behaviour.

## 1.0.1 - 2026-10-26 - Zod 4 security update
- Update `zod` to 4.6.7. Every Zod release before 4.6.6 is covered by the high-severity advisory GHSA-mrhx-c7xc-m3w5: validating an oversized constrained collection can exhaust memory, and no Zod 3 release carries the fix. `npm audit --omit=dev` reports no vulnerability again.
- Keep the Zod 3 validation behaviour. A parameter default is still validated and completed before use, so an omitted object must still supply its required fields.
- Keep each parameter's own description when the parameter is optional or has a default. Zod 4 stores a description on the wrapped schema only, so the shared fallback description could otherwise replace it.
- Tool names, parameters and descriptions published over MCP are unchanged. `server-card.json` is regenerated with Zod 4's JSON Schema output, which spells some constraints differently.

## 1.0.0 - 2026-10-23 - First standalone release
- First standalone server, ported from the getmcpads gateway at revision `3e1c2c8`: 21 native read tools, 25 native write tools and the `snapchat://guide` and `snapchat://reporting-fields` resources.
- Require `SNAPCHAT_ADS_ACCOUNT_IDS` and check every request and every referenced entity against the selected ad account.
- Keep writes off unless `SNAPCHAT_ADS_ENABLE_WRITES` is exactly `true`. Every write previews until `confirm: true`, and campaigns, ad squads and ads are created paused.
- Renew the access token in memory from the refresh credentials, without writing it anywhere, and redact credentials from every error.
- Reach only `adsapi.snapchat.com` and `accounts.snapchat.com`, with no redirect followed, timeouts and a 16 MB response bound.
- Report HTTP 200 replies that carry a failed request or failed items as errors, and an explicit single-create rejection as not applied.
- Leave out the hosted frozen-file uploads, creative gallery UI, alerts and Launcher.
- Require Node.js 22.23.4, 24.22.1, 26.12.1 or newer in those lines, warn on stderr otherwise, and test Node 22, 24 and 26 in CI.
