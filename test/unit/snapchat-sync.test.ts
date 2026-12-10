/**
 * Behaviour synchronized from the getmcpads gateway at revision c1b22d03:
 * account stats read by campaign, rate-limit refusals, coded refusals,
 * explicit deletions and plain customer-list identifiers.
 */
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SnapClient, SnapRateLimited, trackSnapCall } from "../../src/platforms/snapchat/client.js";
import { additive, foldCampaignBreakdown, needsCampaignBreakdown } from "../../src/platforms/snapchat/account-stats.js";
import { ACCOUNT, collect, json, native } from "./catalogue.js";

const { call } = collect();
const campaign = "7a544b38-3037-42ec-8514-464610058e8c";
const squad = "2c1f8a5e-1b0f-4a43-9c1e-7c8b6f5d4e3a";
const ad = "5d6e7f80-1a2b-4c3d-8e9f-0a1b2c3d4e5f";
const media = "bb427192-1670-460b-94e1-6f06d31650ed";
const FIELDS = ["spend", "impressions", "swipes", "conversion_purchases", "conversion_purchases_value"];
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const total = (campaigns: unknown[]) => ({ request_status: "SUCCESS", total_stats: [{ sub_request_status: "SUCCESS", total_stat: {
  id: ACCOUNT, type: "AD_ACCOUNT", granularity: "TOTAL", start_time: "2026-11-01T00:00:00.000+01:00", end_time: "2026-11-13T00:00:00.000+01:00",
  breakdown_stats: { campaign: campaigns } } }] });
const series = (campaigns: unknown[]) => ({ request_status: "SUCCESS", timeseries_stats: [{ sub_request_status: "SUCCESS", timeseries_stat: {
  id: ACCOUNT, type: "AD_ACCOUNT", start_time: "2026-11-10T00:00:00.000+01:00", end_time: "2026-11-12T00:00:00.000+01:00",
  breakdown_stats: { campaign: campaigns } } }] });
const day = (date: string, stats: Record<string, number>) => ({ start_time: `${date}T00:00:00.000+01:00`, end_time: `${date}T23:59:59.000+01:00`, stats });

describe("an ad account's stats read by campaign", () => {
  it("is used only for account stats beyond spend, without a breakdown of their own", () => {
    expect(needsCampaignBreakdown("adaccounts", undefined, ["spend", "impressions"])).toBe(true);
    expect(needsCampaignBreakdown("adaccounts", undefined, ["spend"])).toBe(false);
    expect(needsCampaignBreakdown("adaccounts", "ad", ["spend", "impressions"])).toBe(false);
    expect(needsCampaignBreakdown("campaigns", undefined, ["spend", "impressions"])).toBe(false);
    expect(["spend", "impressions", "swipes", "conversion_purchases", "conversion_purchases_value", "video_views"].every(additive)).toBe(true);
    expect(["uniques", "frequency", "ecpm", "ecpsu", "swipe_up_percent", "conversion_purchases_rate", "impression_composition"].some(additive)).toBe(false);
  });

  it("adds the campaigns' totals up into the account's own stats", () => {
    const out = foldCampaignBreakdown(total([
      { id: "c1", stats: { spend: 10_000_000, impressions: 700, swipes: 20, conversion_purchases: 2, conversion_purchases_value: 80_000_000 } },
      { id: "c2", stats: { spend: 2_500_000, impressions: 200, swipes: 10, conversion_purchases: 0, conversion_purchases_value: 0 } },
    ]), FIELDS, "TOTAL") as any;
    const stat = out.total_stats[0].total_stat;
    expect(stat).not.toHaveProperty("breakdown_stats");
    expect(stat).toMatchObject({ id: ACCOUNT, type: "AD_ACCOUNT", granularity: "TOTAL" });
    expect(stat.stats).toEqual({ spend: 12_500_000, impressions: 900, swipes: 30, conversion_purchases: 2, conversion_purchases_value: 80_000_000 });
  });

  it("gives zero totals when no campaign delivered, and no point to a series", () => {
    expect((foldCampaignBreakdown(total([]), ["spend", "impressions"], "TOTAL") as any).total_stats[0].total_stat.stats).toEqual({ spend: 0, impressions: 0 });
    expect((foldCampaignBreakdown(series([]), ["spend", "impressions"], "DAY") as any).timeseries_stats[0].timeseries_stat.timeseries).toEqual([]);
  });

  it("adds each day up across campaigns, in order", () => {
    const out = foldCampaignBreakdown(series([
      { id: "c1", timeseries: [day("2026-11-11", { spend: 1_000_000, impressions: 50, swipes: 1, conversion_purchases: 0, conversion_purchases_value: 0 }),
        day("2026-11-10", { spend: 10_000_000, impressions: 700, swipes: 20, conversion_purchases: 2, conversion_purchases_value: 80_000_000 })] },
      { id: "c2", timeseries: [day("2026-11-10", { spend: 2_500_000, impressions: 200, swipes: 10, conversion_purchases: 1, conversion_purchases_value: 5_000_000 })] },
    ]), FIELDS, "DAY") as any;
    const points = out.timeseries_stats[0].timeseries_stat.timeseries;
    expect(points.map((p: any) => [p.start_time.slice(0, 10), p.stats.spend, p.stats.impressions, p.stats.conversion_purchases])).toEqual([
      ["2026-11-10", 12_500_000, 900, 3], ["2026-11-11", 1_000_000, 50, 0]]);
  });

  it("merges a dimension's rows across campaigns by their value", () => {
    const out = foldCampaignBreakdown(total([
      { id: "c1", dimension_stats: [{ age_bucket: "18-24", spend: 3_000_000, impressions: 300 }, { age_bucket: "25-34", spend: 1_000_000, impressions: 100 }] },
      { id: "c2", dimension_stats: [{ age_bucket: "18-24", spend: 2_000_000, impressions: 200 }] },
    ]), ["spend", "impressions"], "TOTAL") as any;
    expect(out.total_stats[0].total_stat.dimension_stats).toEqual([
      { age_bucket: "18-24", spend: 5_000_000, impressions: 500 },
      { age_bucket: "25-34", spend: 1_000_000, impressions: 100 },
    ]);
  });

  it("never adds up reach, frequency or rates, and refuses an answer in several pages", () => {
    const out = foldCampaignBreakdown(total([{ id: "c1", stats: { spend: 1_000_000, uniques: 400, frequency: 1.5 } }, { id: "c2", stats: { spend: 1_000_000, uniques: 300, frequency: 2 } }]), ["spend", "uniques", "frequency"], "TOTAL") as any;
    expect(out.total_stats[0].total_stat.stats).toEqual({ spend: 2_000_000, uniques: null, frequency: null });
    expect(() => foldCampaignBreakdown({ ...total([]), paging: { next_link: "https://adsapi.snapchat.com/next" } }, FIELDS, "TOTAL")).toThrow(/more than one page/);
  });

  it("snapchat_get_insights reads account fields beyond spend by campaign, and leaves spend and a chosen breakdown alone", async () => {
    const f = vi.fn(async () => json(total([{ id: "c1", stats: { spend: 4_000_000, impressions: 40, uniques: 30 } }])));
    vi.stubGlobal("fetch", f);
    const range = { startTime: "2026-11-01T00:00:00Z", endTime: "2026-11-02T00:00:00Z" };
    const r = await call("snapchat_get_insights", { ...range, fields: ["spend", "impressions", "uniques"] });
    expect(new URL(String((f.mock.calls[0] as unknown[])[0])).searchParams.get("breakdown")).toBe("campaign");
    expect(r.data.data.total_stats[0].total_stat.stats).toEqual({ spend: 4_000_000, impressions: 40, uniques: null });
    expect(r.data.accountStats).toMatchObject({ readBy: "campaign", notAvailable: ["uniques"] });
    const spend = await call("snapchat_get_insights", { ...range, fields: ["spend"] });
    expect(new URL(String((f.mock.calls[1] as unknown[])[0])).searchParams.has("breakdown")).toBe(false);
    expect(spend.data).not.toHaveProperty("accountStats");
    await call("snapchat_get_insights", { ...range, fields: ["spend", "impressions"], breakdown: "ad" });
    expect(new URL(String((f.mock.calls[2] as unknown[])[0])).searchParams.get("breakdown")).toBe("ad");
  });
});

describe("rate limit", () => {
  const limited = () => new Response('{"request_status":"ERROR"}', { status: 429, headers: { "retry-after": "30" } });

  it("reports a 429 before any write as not applied, with the time to send it again", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-18T17:00:00.000Z"));
    const f = vi.fn(async () => limited());
    vi.stubGlobal("fetch", f);
    const r = await call("snapchat_update_status", { kind: "campaign", entityId: campaign, status: "PAUSED", confirm: true });
    expect(r.error).toBe(true);
    expect(r.data).toMatchObject({ applied: false, outcome: "rate_limited", retryAt: "2026-11-18T17:00:30.000Z", retrySafe: true });
  });

  it("never reports a 429 that follows a sent write in the same call as not applied", async () => {
    const api = new SnapClient({ accessToken: "x", allowedAccountIds: [ACCOUNT] });
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => (init.method === "POST" ? json({ request_status: "SUCCESS" }) : limited())));
    const before = await trackSnapCall(() => api.request(`/campaigns/${campaign}`).catch((e) => e));
    expect(before).toBeInstanceOf(SnapRateLimited);
    expect(before.afterWrite).toBe(false);
    const after = await trackSnapCall(async () => {
      await api.request(`/adaccounts/${ACCOUNT}/campaigns`, { method: "POST", body: { campaigns: [{}] } });
      return api.request(`/campaigns/${campaign}`).catch((e) => e);
    });
    expect(after.afterWrite).toBe(true);
    vi.stubGlobal("fetch", vi.fn(async () => limited()));
    const refused = await trackSnapCall(async () => {
      await api.request(`/adaccounts/${ACCOUNT}/campaigns`, { method: "POST", body: { campaigns: [{}] } }).catch(() => undefined);
      return api.request(`/campaigns/${campaign}`).catch((e) => e);
    });
    expect(refused.afterWrite).toBe(false);
    expect((await api.request(`/campaigns/${campaign}`).catch((e) => e)).afterWrite).toBe(true);
  });
});

describe("coded refusals", () => {
  const spec = { name: "QA", start_time: "2027-01-01T10:00:00+01:00", end_time: "2027-01-02T10:00:00+01:00", daily_budget_micro: 20_000_000 };
  it.each([[200, true], [400, true], [500, false]])("classifies any coded single-create refusal (HTTP %i) as rejected unless the server failed", async (status, rejected) => {
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => init.method === "GET"
      ? native("adaccount", { id: ACCOUNT, test: true })
      : json({ request_status: "ERROR", campaigns: [{ sub_request_status: "ERROR", sub_request_error_reason: "Error code: E21005, message: optimization goal not allowed for this placement" }] }, status)));
    const r = await call("snapchat_create_campaign", { spec, confirm: true });
    expect(r.error).toBe(true);
    if (rejected) expect(r.data).toMatchObject({ applied: false, outcome: "rejected" });
    else expect(r.data).not.toHaveProperty("outcome");
  });

  it.each([[400, true], [500, false]])("records a coded media upload refusal (HTTP %i) as rejected unless the server failed", async (status, rejected) => {
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => init.method === "GET"
      ? native("media", { id: media, ad_account_id: ACCOUNT, type: "IMAGE", media_status: "PENDING_UPLOAD" })
      : json({ request_status: "ERROR", error_code: "E2601", debug_message: "The media does not meet our requirements" }, status)));
    const r = await call("snapchat_upload_media", { mediaId: media, fileName: "a.png", mimeType: "image/png", base64: "iVBORw0KGgo=", confirm: true });
    expect(r.error).toBe(true);
    if (rejected) expect(r.data).toMatchObject({ applied: false, outcome: "rejected" });
    else expect(r.data).not.toHaveProperty("outcome");
  });
});

describe("deletion", () => {
  function snap() {
    const state: Record<string, Record<string, unknown> | undefined> = {
      [`campaigns/${campaign}`]: { id: campaign, ad_account_id: ACCOUNT, name: "QA", status: "PAUSED" },
      [`adsquads/${squad}`]: { id: squad, campaign_id: campaign, name: "QA", status: "PAUSED" },
      [`ads/${ad}`]: { id: ad, ad_squad_id: squad, name: "QA", status: "PAUSED" },
    };
    const deletes: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: unknown, init: RequestInit = {}) => {
      const path = new URL(String(input)).pathname.replace("/v1/", "");
      const key = path.split("/").slice(-2).join("/");
      if ((init.method ?? "GET") === "DELETE") {
        deletes.push(path);
        state[key] = undefined;
        return json({ request_status: "SUCCESS" });
      }
      const value = state[key];
      if (!value) return json({ request_id: "r", request_status: "ERROR", error_code: "E3003", debug_message: "Resource can not be found" }, 400);
      const collection = key.split("/")[0];
      return json({ request_status: "SUCCESS", [collection]: [{ sub_request_status: "SUCCESS", [collection.slice(0, -1)]: value }] });
    }));
    return deletes;
  }

  it.each([
    ["snapchat_delete_campaign", { campaignId: campaign }, `campaigns/${campaign}`],
    ["snapchat_delete_adsquad", { adSquadId: squad }, `adsquads/${squad}`],
    ["snapchat_delete_ad", { adId: ad }, `ads/${ad}`],
  ])("%s previews, then sends DELETE and confirms the entity is gone", async (name, ids, path) => {
    const deletes = snap();
    const preview = await call(name, ids);
    expect(preview.data).toMatchObject({ preview: true, applied: false, permanent: true, deletes: { name: "QA" } });
    expect(deletes).toHaveLength(0);
    const done = await call(name, { ...ids, confirm: true });
    expect(deletes).toEqual([path]);
    expect(done.data).toMatchObject({ applied: true, verification: { confirmed: true } });
  });
});

describe("customer-list members", () => {
  const sha = (v: string) => createHash("sha256").update(v).digest("hex");
  it("hashes plain emails and phones on the server and never returns them", async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(native("segment", { id: "12345", ad_account_id: ACCOUNT, source_type: "FIRST_PARTY" }))
      .mockResolvedValueOnce(json({ request_status: "SUCCESS" }))
      .mockResolvedValueOnce(native("segment", { id: "12345", ad_account_id: ACCOUNT, source_type: "FIRST_PARTY" }))
      .mockResolvedValueOnce(json({ request_status: "SUCCESS" }));
    vi.stubGlobal("fetch", f);
    const preview = await call("snapchat_update_audience_users", { segmentId: "12345", action: "add", emails: [" Person@Example.com "] });
    expect(preview.data).toMatchObject({ preview: true, schema: "EMAIL_SHA256", count: 1 });
    expect(preview.text).not.toContain("example.com");
    const emails = await call("snapchat_update_audience_users", { segmentId: "12345", action: "add", emails: [" Person@Example.com "], confirm: true });
    expect(emails.text).not.toContain("example.com");
    expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ users: [{ schema: ["EMAIL_SHA256"], data: [[sha("person@example.com")]] }] });
    await call("snapchat_update_audience_users", { segmentId: "12345", action: "remove", phones: ["+1 (555) 123-4567"], confirm: true });
    expect(JSON.parse(f.mock.calls[3][1].body)).toEqual({ users: [{ schema: ["PHONE_SHA256"], data: [[sha("15551234567")]] }] });
  });

  it("asks for exactly one kind of identifier and refuses a local phone number, without network", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    expect((await call("snapchat_update_audience_users", { segmentId: "12345", action: "add", emails: ["a@example.com"], phones: ["+15551234567"] })).error).toBe(true);
    expect((await call("snapchat_update_audience_users", { segmentId: "12345", action: "add", hashes: ["a".repeat(64)] })).error).toBe(true);
    const local = await call("snapchat_update_audience_users", { segmentId: "12345", action: "add", phones: ["0612345678"] });
    expect(local.error).toBe(true);
    expect(local.text).not.toContain("0612345678");
    expect(f).not.toHaveBeenCalled();
  });
});
