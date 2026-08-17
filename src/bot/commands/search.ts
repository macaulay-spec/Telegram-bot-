/**
 * /search <query> — with an argument, searches immediately;
 * without one, asks the user for a title.
 */

import { bot } from "../bot.js";
import { runSearchFlow } from "../flows/searchFlow.js";
import { MSG } from "../messages.js";

bot.command("search", async (ctx) => {
  const query = ctx.match?.trim();
  if (query) {
    await runSearchFlow(ctx, query);
  } else {
    ctx.session.searchTypeFilter = undefined;
    await ctx.reply(MSG.askSearch);
  }
});
