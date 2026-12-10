/**
 * snapchat-ads-mcp-server: an open-source MCP server for the Snapchat Marketing API.
 * Copyright 2026 GetMCPAds. https://www.getmcpads.com
 * SPDX-License-Identifier: Apache-2.0
 *
 * Snap answers an ad account's own stats with spend only (E1008). Account
 * figures are read by campaign and added back up into the shape of an account
 * answer, so a reader keeps reading total_stat.stats, total_stat.dimension_stats
 * and timeseries_stat.timeseries as before.
 */
import type { Row } from "./client.js";

export const ACCOUNT_BREAKDOWN = "campaign";

/** Figures that cannot be added across campaigns: reach, frequency, costs per unit, rates and shares. */
const NOT_ADDITIVE = /(uniq|frequen|ecp|cpm|cpc|cpa|cpv|percent|rate|ratio|composition|avg|average|roas)/;
export const additive = (field: string): boolean => !NOT_ADDITIVE.test(field);

/** True when a request for account stats must be read by campaign. */
export function needsCampaignBreakdown(level: string, breakdown: string | undefined, fields: string[]): boolean {
  return level === "adaccounts" && !breakdown && fields.some((f) => f !== "spend");
}

const isRow = (v: unknown): v is Row => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const list = (v: unknown): Row[] => (Array.isArray(v) ? v.filter(isRow) : []);

function sumFigures(parts: Row[], fields: string[]): Row {
  const out: Row = {};
  for (const field of fields) {
    if (!additive(field)) {
      out[field] = null;
      continue;
    }
    let total = 0;
    for (const part of parts) {
      const value = part[field];
      if (typeof value === "number" && Number.isFinite(value)) total += value;
      else if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) total += Number(value);
    }
    out[field] = total;
  }
  return out;
}

function mergeDimensions(rows: Row[], fields: string[]): Row[] {
  const groups = new Map<string, { key: Row; parts: Row[] }>();
  for (const row of rows) {
    const figures = isRow(row.stats) ? { ...row, ...row.stats } : row;
    const key = Object.fromEntries(Object.entries(row).filter(([k]) => k !== "stats" && !fields.includes(k)));
    const id = JSON.stringify(Object.keys(key).sort().map((k) => [k, key[k]]));
    const group = groups.get(id) ?? { key, parts: [] };
    group.parts.push(figures);
    groups.set(id, group);
  }
  return [...groups.values()].map((g) => ({ ...g.key, ...sumFigures(g.parts, fields) }));
}

function foldNodes(nodes: Row[], fields: string[], base: Row): Row {
  const out: Row = { ...base };
  const series = nodes.flatMap((n) => list(n.timeseries));
  const dims = nodes.flatMap((n) => list(n.dimension_stats));
  if (series.length || nodes.some((n) => Array.isArray(n.timeseries))) {
    const byStart = new Map<string, Row[]>();
    for (const point of series) {
      const start = String(point.start_time ?? "");
      byStart.set(start, [...(byStart.get(start) ?? []), point]);
    }
    out.timeseries = [...byStart.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, points]) => foldNodes(points, fields, { start_time: points[0].start_time, end_time: points[0].end_time }));
  } else if (dims.length || nodes.some((n) => Array.isArray(n.dimension_stats))) {
    out.dimension_stats = mergeDimensions(dims, fields);
  } else {
    out.stats = sumFigures(nodes.map((n) => (isRow(n.stats) ? n.stats : n)), fields);
  }
  return out;
}

/** An account answer rebuilt from Snap's answer by campaign (breakdown=campaign). */
export function foldCampaignBreakdown(body: Row, fields: string[], granularity: string): Row {
  if (isRow(body.paging) && body.paging.next_link) {
    throw new Error("Snapchat answered the account's stats by campaign with more than one page; read them by campaign.");
  }
  const wrapperKey = Array.isArray(body.total_stats) ? "total_stats" : Array.isArray(body.timeseries_stats) ? "timeseries_stats" : null;
  if (!wrapperKey) return body;
  const statKey = wrapperKey === "total_stats" ? "total_stat" : "timeseries_stat";
  return {
    ...body,
    [wrapperKey]: list(body[wrapperKey]).map((wrapper) => {
      const stat = isRow(wrapper[statKey]) ? (wrapper[statKey] as Row) : null;
      if (!stat) return wrapper;
      const { breakdown_stats, ...rest } = stat;
      const campaigns = list(isRow(breakdown_stats) ? breakdown_stats[ACCOUNT_BREAKDOWN] : undefined);
      const folded = foldNodes(campaigns, fields, rest);
      // No campaign delivered: an account series has no point, and its totals are zero.
      if (!campaigns.length && granularity !== "TOTAL") folded.timeseries = [];
      return { ...wrapper, [statKey]: folded };
    }),
  };
}
