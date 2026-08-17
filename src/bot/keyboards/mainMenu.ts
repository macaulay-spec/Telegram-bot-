import { InlineKeyboard } from "grammy";
import { CB } from "../callbackData.js";

/** /start main menu — spec §9 */
export function mainMenuKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text("🔎 Search", CB.MAIN_SEARCH)
    .text("🔥 Trending", CB.MAIN_TRENDING)
    .row()
    .text("🆕 Latest", CB.MAIN_LATEST)
    .text("🎬 Movies", CB.MAIN_MOVIES)
    .row()
    .text("📺 Series", CB.MAIN_SERIES)
    .text("📥 My Downloads", CB.MAIN_DOWNLOADS)
    .row()
    .text("❓ Help", CB.MAIN_HELP);
}
