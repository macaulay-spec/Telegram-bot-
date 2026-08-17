import { InlineKeyboard } from "grammy";
import type { MediaItem } from "../../services/zst/types.js";
import { CB, navData, selData, type ResultKind } from "../callbackData.js";

const PAGE_SIZE = 5;

/**
 * Search/trending/latest results list with pagination:
 *   [⬅️ Previous] [1/5] [Next ➡️]
 *   [🎬 item] [🎬 item] …
 */
export function resultsKeyboard(
  items: MediaItem[],
  opts: { kind: ResultKind; page: number; totalPages: number },
): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  const start = (opts.page - 1) * PAGE_SIZE;
  const slice = items.slice(start, start + PAGE_SIZE);
  slice.forEach((item, i) => {
    const icon = item.type === "series" ? "📺" : "🎬";
    keyboard
      .text(`${icon} ${truncate(item.title, 30)}${item.year ? ` (${item.year})` : ""}`, selData(opts.kind, start + i))
      .row();
  });

  if (opts.totalPages > 1) {
    keyboard
      .text("⬅️ Previous", navData(opts.kind, Math.max(1, opts.page - 1)))
      .text(`${opts.page}/${opts.totalPages}`, CB.BACK_MENU)
      .text("Next ➡️", navData(opts.kind, Math.min(opts.totalPages, opts.page + 1)));
  } else {
    keyboard.text("🔙 Back", CB.BACK_MENU);
  }
  return keyboard;
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
