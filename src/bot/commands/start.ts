/**
 * /start — main menu + safe deep links (spec §9, §32).
 *
 * Deep links: /start movie_ID or /start series_ID
 * Parameters are strictly validated ([a-zA-Z0-9_-]{1,64}) and resolved
 * through the ZST adapter; nothing else is ever fetched.
 */

import { bot } from "../bot.js";
import { zstApi } from "../../services/zst/index.js";
import { mainMenuKeyboard } from "../keyboards/mainMenu.js";
import { showMovieDetails, showSeriesDetails } from "../flows/detailFlow.js";
import { MSG } from "../messages.js";
import { userFacingError } from "../errorText.js";

const DEEP_LINK_PATTERN = /^(movie|series)_([A-Za-z0-9_-]{1,64})$/;

bot.command("start", async (ctx) => {
  const payload = ctx.match?.trim();
  if (payload) {
    const match = DEEP_LINK_PATTERN.exec(payload);
    if (!match) {
      await ctx.reply(MSG.invalidSelection);
      return;
    }
    const [, type, id] = match;
    try {
      const item = await zstApi.resolveById(id!, type === "series" ? "series" : "movie");
      if (item.type === "series") await showSeriesDetails(ctx, item);
      else await showMovieDetails(ctx, item);
      return;
    } catch (err) {
      await ctx.reply(userFacingError(err));
      return;
    }
  }
  ctx.session.selectedMedia = undefined;
  await ctx.reply(MSG.start, { parse_mode: "HTML", reply_markup: mainMenuKeyboard() });
});
