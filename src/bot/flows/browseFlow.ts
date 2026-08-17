/**
 * Browse flows — trending and latest, with pagination and editing.
 */

import type { BotContext } from "../sessionStorage.js";
import { getLatest, getTrending } from "../../services/zst/index.js";
import { resultsKeyboard } from "../keyboards/searchResults.js";
import { latestHeader, trendingHeader } from "../formatters.js";
import { userFacingError } from "../errorText.js";
import type { ResultKind } from "../callbackData.js";

export async function runBrowseFlow(
  ctx: BotContext,
  kind: Exclude<ResultKind, "search">,
  page = 1,
  editMessageId?: number,
): Promise<void> {
  const busy = editMessageId
    ? ctx.api.editMessageText(ctx.chat!.id, editMessageId, "⏳ Loading…").catch(() => undefined)
    : Promise.resolve();
  try {
    const result = kind === "trending" ? await getTrending(page) : await getLatest(page);
    if (result.items.length === 0) {
      const text = "🔎 No results found.";
      if (editMessageId) await ctx.api.editMessageText(ctx.chat!.id, editMessageId, text).catch(() => undefined);
      else await ctx.reply(text);
      return;
    }
    ctx.session.currentSearch = undefined;
    ctx.session.searchPage = page;
    ctx.session.searchTotalPages = result.hasMore ? page + 1 : page;
    ctx.session.searchResults = result.items;

    const header = kind === "trending" ? trendingHeader() : latestHeader();
    const totalPages = result.hasMore ? page + 1 : page;
    if (editMessageId) {
      await busy;
      await ctx.api.editMessageText(ctx.chat!.id, editMessageId, header, {
        parse_mode: "HTML",
        reply_markup: resultsKeyboard(result.items, { kind, page, totalPages }),
      });
    } else {
      await ctx.reply(header, {
        parse_mode: "HTML",
        reply_markup: resultsKeyboard(result.items, { kind, page, totalPages }),
      });
    }
  } catch (err) {
    const text = userFacingError(err);
    if (editMessageId) await ctx.api.editMessageText(ctx.chat!.id, editMessageId, text).catch(() => undefined);
    else await ctx.reply(text);
  }
}
