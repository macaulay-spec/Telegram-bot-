/**
 * User-facing message templates (spec §9–§33).
 * These are the ONLY strings shown to users — errors never leak internals.
 */

export const MSG = {
  start: `🎬 MOVIEBOX BOT

Search movies and TV series, discover trending titles, view available information, watch available content, or prepare an authorized media download.

Choose an option below — or simply type a title to search.`,

  help: `❓ HELP

🔎 <b>Search</b> — tap Search or just type a title (e.g. <i>Avengers</i>)
🔥 <b>Trending</b> — what's popular right now
🆕 <b>Latest</b> — newest arrivals
🎬 <b>Movies</b> / 📺 <b>Series</b> — search within a category
📥 <b>My Downloads</b> — your queued and finished downloads

Commands:
/start · /help · /menu · /search &lt;title&gt; · /trending · /latest
/movies · /series · /mydownloads · /cancel · /history`,

  askSearch: "🔎 What would you like to find?\n\nType a movie or series title…",
  askMovies: "🎬 Which movie are you looking for?\n\nType a movie title…",
  askSeries: "📺 Which series are you looking for?\n\nType a series title…",

  searching: "🔎 Searching…",
  searchHeader: (query: string) => `🔎 SEARCH RESULTS\n<i>${escapeHtml(query)}</i>`,
  noResults: "🔎 No results found.",

  unavailable: "⚠️ Movie service is temporarily unavailable. Please try again later.",
  invalidSelection: "⚠️ That option is no longer available. Please try again.",
  processingFailure: "⚠️ We couldn't prepare that media right now. Please try again later.",
  notConfigured: "⚠️ The movie service is not configured on this deployment yet.",

  seasonSelect: (title: string) => `📺 <b>${escapeHtml(title)}</b>\n\n📺 SELECT SEASON`,
  episodesHeader: (title: string, season: number) =>
    `📺 <b>${escapeHtml(title)}</b>\n📺 SEASON ${season}\n\nSelect an episode:`,
  noSeasons: "⚠️ Season information is not available for this series.",

  chooseQuality: (title: string) => `⬇️ <b>${escapeHtml(title)}</b>\n\n⬇️ CHOOSE QUALITY`,
  chooseSubtitle: (title: string, quality: string) =>
    `⬇️ <b>${escapeHtml(title)}</b>\n🎞 Quality: ${escapeHtml(quality)}\n\n📝 SUBTITLE`,

  watchNow: (title: string, quality: string) =>
    `▶️ <b>${escapeHtml(title)}</b>\n🎞 ${escapeHtml(quality)}\n\n▶️ WATCH NOW\n\nThis link is temporary and may expire — if it stops working, tap Watch again to refresh it.`,
  noPlayback: "⚠️ No playable source is currently available for this title.",

  queued: (title: string, quality: string, subtitle: string) =>
    `⏳ DOWNLOAD QUEUED\n\n🎬 ${escapeHtml(title)}\n🎞 Quality: ${escapeHtml(quality)}\n🇬🇧 Subtitle: ${escapeHtml(subtitle)}\n\nYour request has been added to the processing queue. Use /mydownloads to track progress.`,

  ready: (title: string, quality: string, subtitle: string, size: string, extra: string) =>
    `✅ DOWNLOAD READY\n\n🎬 ${escapeHtml(title)}\n🎞 Quality: ${escapeHtml(quality)}\n🇬🇧 Subtitles: ${escapeHtml(subtitle)}\n📦 Size: ${size}\n\n${extra}`,

  maintenance: "🛠 The bot is under maintenance. Please try again later.",
  rateLimited: (seconds: number) =>
    `⚠️ You're searching too fast. Please wait about ${seconds} seconds and try again.`,

  jobsEmpty: "📥 You don't have any downloads yet.\n\nFind a movie or series and tap ⬇️ Download!",
  cancelled: "✅ Cancelled.",
  cancelNothing: "You have no active downloads to cancel.",
} as const;

export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export function formatSize(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}
