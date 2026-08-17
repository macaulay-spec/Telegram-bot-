import { bot } from "../bot.js";
import { runBrowseFlow } from "../flows/browseFlow.js";

bot.command("trending", async (ctx) => {
  await runBrowseFlow(ctx, "trending", 1);
});

bot.command("latest", async (ctx) => {
  await runBrowseFlow(ctx, "latest", 1);
});

bot.command("movies", async (ctx) => {
  ctx.session.searchTypeFilter = "movie";
  await ctx.reply("🎬 Which movie are you looking for?\n\nType a movie title…");
});

bot.command("series", async (ctx) => {
  ctx.session.searchTypeFilter = "series";
  await ctx.reply("📺 Which series are you looking for?\n\nType a series title…");
});
