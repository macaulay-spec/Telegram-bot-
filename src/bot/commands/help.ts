import { bot } from "../bot.js";
import { mainMenuKeyboard } from "../keyboards/mainMenu.js";
import { MSG } from "../messages.js";

bot.command("help", async (ctx) => {
  await ctx.reply(MSG.help, { parse_mode: "HTML", reply_markup: mainMenuKeyboard() });
});

bot.command("menu", async (ctx) => {
  ctx.session.selectedMedia = undefined;
  await ctx.reply(MSG.start, { parse_mode: "HTML", reply_markup: mainMenuKeyboard() });
});
