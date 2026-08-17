/**
 * Registration — wires all middleware, commands, callbacks and the
 * natural-language text handler onto the bot.
 */

import { bot } from "./bot.js";
import { enrichContext } from "./middleware/context.js";
import { runSearchFlow } from "./flows/searchFlow.js";
import type { BotContext } from "./sessionStorage.js";

// Order matters: middleware first, then commands/callbacks.
bot.use(enrichContext);

await import("./commands/start.js");
await import("./commands/help.js");
await import("./commands/search.js");
await import("./commands/browse.js");
await import("./commands/mydownloads.js");
await import("./commands/cancel.js");
await import("./commands/admin.js");
await import("./callbacks/index.js");

// Natural text → search (spec §10): any non-command message is a search.
bot.on("message:text", async (ctx: BotContext) => {
  const text = ctx.message?.text?.trim() ?? "";
  if (!text || text.startsWith("/")) return;
  // Guard against oversized queries.
  if (text.length > 300) {
    await ctx.reply("⚠️ Please keep your search under 300 characters.");
    return;
  }
  await runSearchFlow(ctx, text, { type: ctx.session.searchTypeFilter });
});

// Fallback for all other messages.
bot.on("message", async (ctx) => {
  await ctx.reply("🎬 Send me a movie or series title to search — or /menu for options.");
});

export function isRegistered(): boolean {
  return true;
}
