/**
 * Central callback-data conventions. Every inline button uses these
 * builders/parsers so data never drifts between keyboards and handlers.
 */

export const CB = {
  MAIN_SEARCH: "m:search",
  MAIN_TRENDING: "m:trending",
  MAIN_LATEST: "m:latest",
  MAIN_MOVIES: "m:movies",
  MAIN_SERIES: "m:series",
  MAIN_DOWNLOADS: "m:downloads",
  MAIN_HELP: "m:help",
  BACK_MENU: "back:menu",
  BACK_RESULTS: "back:results",
  BACK_SEASONS: "back:seasons",
  WATCH: "watch",
  DOWNLOAD: "dl",
  EP_WATCH: "epwatch",
  EP_DOWNLOAD: "epdl",
  SUB_NONE: "sub:none",
  ADMIN: "admin",
  ADMIN_STATS: "admin:stats",
  ADMIN_ERRORS: "admin:errors",
  ADMIN_MAINT_ON: "admin:maint:on",
  ADMIN_MAINT_OFF: "admin:maint:off",
  ADMIN_CLEAR_CACHE: "admin:clearcache",
  ADMIN_PURGE: "admin:purge",
  ADMIN_CANCEL_ALL: "admin:cancelall",
  JOBS_REFRESH: "jobs:refresh",
} as const;

export type ResultKind = "search" | "trending" | "latest";

/** sanitize a label for safe callback data (max 64 bytes) */
export function safeLabel(label: string): string {
  return label
    .replace(/[^a-zA-Z0-9.-]/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 40);
}

export function selData(kind: ResultKind, index: number): string {
  return `sel:${kind}:${index}`;
}

export function navData(kind: ResultKind, page: number): string {
  return `nav:${kind}:${page}`;
}

export function seasonData(season: number): string {
  return `season:${season}`;
}

export function episodeData(episode: number): string {
  return `ep:${episode}`;
}

export function episodeNavData(page: number): string {
  return `epnav:${page}`;
}

export function qualityData(quality: string): string {
  return `q:${safeLabel(quality)}`;
}

export function subtitleData(lang: string): string {
  return `sub:${safeLabel(lang)}`;
}

export function jobCancelData(jobId: string): string {
  return `jobcancel:${jobId.slice(0, 24)}`;
}

export function jobLinkData(jobId: string): string {
  return `joblink:${jobId.slice(0, 24)}`;
}

export interface ParsedCallback {
  prefix: string;
  args: string[];
}

export function parseData(data: string): ParsedCallback {
  const parts = data.split(":");
  return { prefix: parts[0] ?? "", args: parts.slice(1) };
}
