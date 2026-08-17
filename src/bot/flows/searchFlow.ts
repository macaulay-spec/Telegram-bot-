/**
 * Search flow — shared by /search, the Search button and natural text.
 * Uses message editing for a smooth UX (spec §42).
 */

import type { BotContext } from "../sessionStorage.js";
import { searchMedia } from "../../services/zst/index.js";
import { recordSearch } from "../../services/users/users.js";
import { resultsKeyboard } from "../keyboards/searchResults.js";
import { MSG } from "../messages.js";
import { userFacingError } from "../errorText.js";
import { checkRateLimit, searchRules } from "../../services/cache/rateLimit.js";
import type { MediaType } from "../../services/zst/types.js";

export async function runSearchFlow(
  ctx: BotContext,
  query: string,
  opts: { type?: MediaType; page?: number } = {},
): Promise<void> {
  const trimmed = query.trim();
  if (!trimmed) {
    await ctx.reply(MSG.askSearch);
    return;
  }

  // Rate limiting: per-user, per-minute + per-hour (spec §29).
  const scope = String(ctx.from?.id ?? "anonymous");
  const perMinute = await checkRateLimit(scope, searchRules.perMinute);
  const perHour = await checkRateLimit(scope, searchRules.perHour);
  if (!perMinute.allowed || !perHour.allowed) {
    const wait = Math.max(perMinute.retryAfterSeconds, perHour.retryAfterSeconds);
    await ctx.reply(MSG.rateLimited(wait));
    return;
  }

  const statusMessage = await ctx.reply(MSG.searching);
  try {
    const page = opts.page ?? 1;
    const result = await searchMedia(trimmed, { page, type: opts.type });

    if (result.items.length === 0) {
      await ctx.api.editMessageText(ctx.chat!.id, statusMessage.message_id, MSG.noResults).catch(() => undefined);
      await recordSearch(ctx.from!.id, trimmed, 0).catch(() => undefined);
      return;
    }

    const totalPages = result.totalPages ?? 1;
    ctx.session.currentSearch = trimmed;
    ctx.session.searchTypeFilter = opts.type;
    ctx.session.searchPage = page;
    ctx.session.searchTotalPages = totalPages;
    ctx.session.searchResults = result.items;

    await ctx.api.editMessageText(ctx.chat!.id, statusMessage.message_id, MSG.searchHeader(trimmed), {
      parse_mode: "HTML",
      reply_markup: resultsKeyboard(result.items, { kind: "search", page, totalPages }),
    });
    await recordSearch(ctx.from!.id, trimmed, result.items.length).catch(() => undefined);
  } catch (err) {
    await ctx.api
      .editMessageText(ctx.chat!.id, statusMessage.message_id, userFacingError(err))
      .catch(() => undefined);
  }
}
