import { InlineKeyboard } from "grammy";
import type { EpisodeSummary } from "../../services/zst/types.js";
import { CB, episodeData, episodeNavData } from "../callbackData.js";

const PAGE_SIZE = 8;

/** Episode selector with pagination for large seasons. */
export function episodesKeyboard(
  episodes: EpisodeSummary[],
  opts: { page: number },
): InlineKeyboard {
  const totalPages = Math.max(1, Math.ceil(episodes.length / PAGE_SIZE));
  const page = Math.min(Math.max(1, opts.page), totalPages);
  const start = (page - 1) * PAGE_SIZE;
  const slice = episodes.slice(start, start + PAGE_SIZE);

  const keyboard = new InlineKeyboard();
  for (const episode of slice) {
    keyboard
      .text(
        `Episode ${episode.episode}${episode.title ? ` — ${truncate(episode.title, 24)}` : ""}`,
        episodeData(episode.episode),
      )
      .row();
  }
  if (totalPages > 1) {
    keyboard
      .text("⬅️", episodeNavData(Math.max(1, page - 1)))
      .text(`${page}/${totalPages}`, CB.BACK_SEASONS)
      .text("➡️", episodeNavData(Math.min(totalPages, page + 1)));
  } else {
    keyboard.text("🔙 Seasons", CB.BACK_SEASONS);
  }
  return keyboard;
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
