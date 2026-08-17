/**
 * Detail message builders — render ONLY fields the ZST API actually supplied.
 * Absent fields are simply omitted; nothing is ever invented.
 */

import type {
  EpisodeSummary,
  MediaDetails,
} from "../services/zst/types.js";
import { escapeHtml } from "./messages.js";

function line(icon: string, label: string, value: string | null): string {
  return value ? `${icon} ${label}: ${value}` : "";
}

export function movieDetailsText(details: MediaDetails): string {
  const parts: string[] = [`🎬 <b>${escapeHtml(details.title)}</b>`];
  if (details.year !== null) parts.push(line("📅", "Year", String(details.year)));
  if (details.rating !== null) parts.push(line("⭐", "Rating", details.rating.toFixed(1)));
  if (details.genres.length > 0) parts.push(line("🎭", "Genres", details.genres.join(", ")));
  if (details.language) parts.push(line("🌍", "Language", details.language));
  if (details.runtimeMinutes !== null) parts.push(line("⏱", "Runtime", `${details.runtimeMinutes} min`));
  if (details.overview) parts.push("", `📝 <i>${escapeHtml(details.overview.slice(0, 900))}</i>`);
  return parts.filter(Boolean).join("\n");
}

export function seriesDetailsText(details: MediaDetails): string {
  const parts: string[] = [`📺 <b>${escapeHtml(details.title)}</b>`];
  if (details.year !== null) parts.push(line("📅", "Year", String(details.year)));
  if (details.rating !== null) parts.push(line("⭐", "Rating", details.rating.toFixed(1)));
  if (details.genres.length > 0) parts.push(line("🎭", "Genres", details.genres.join(", ")));
  if (details.language) parts.push(line("🌍", "Language", details.language));
  if (details.seasons && details.seasons.length > 0) {
    parts.push(line("📺", "Seasons", String(details.seasons.length)));
  }
  if (details.overview) parts.push("", `📝 <i>${escapeHtml(details.overview.slice(0, 900))}</i>`);
  return parts.filter(Boolean).join("\n");
}

export function episodeDetailsText(
  details: MediaDetails,
  season: number,
  episode: EpisodeSummary,
): string {
  const code = `S${String(season).padStart(2, "0")}E${String(episode.episode).padStart(2, "0")}`;
  const parts: string[] = [
    `🎬 <b>${escapeHtml(details.title)}</b>\n${code}`,
  ];
  if (episode.title) parts.push(`<b>${escapeHtml(episode.title)}</b>`);
  if (episode.overview) parts.push("", `📝 <i>${escapeHtml(episode.overview.slice(0, 700))}</i>`);
  return parts.join("\n");
}

export function trendingHeader(): string {
  return "🔥 TRENDING NOW";
}

export function latestHeader(): string {
  return "🆕 LATEST";
}
