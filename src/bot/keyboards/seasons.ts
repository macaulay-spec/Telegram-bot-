import { InlineKeyboard } from "grammy";
import type { SeasonSummary } from "../../services/zst/types.js";
import { CB, seasonData } from "../callbackData.js";

/** Season selector — built dynamically from what the API returns. */
export function seasonsKeyboard(seasons: SeasonSummary[]): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  seasons.forEach((season) => {
    keyboard
      .text(
        `Season ${season.number}${season.episodeCount !== null ? ` (${season.episodeCount} ep.)` : ""}`,
        seasonData(season.number),
      )
      .row();
  });
  keyboard.text("🔙 Back", CB.BACK_RESULTS);
  return keyboard;
}
