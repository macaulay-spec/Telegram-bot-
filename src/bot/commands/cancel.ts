/**
 * /cancel — clears the conversation state and cancels the user's
 * active (non-terminal) media jobs.
 */

import { InlineKeyboard } from "grammy";
import { bot } from "../bot.js";
import { listJobsForUser, updateJobStatus } from "../../services/jobs/jobs.js";
import { queueManager } from "../../services/queue/queues.js";
import { clearSession } from "../../services/cache/session.js";
import { CB } from "../callbackData.js";
import { MSG } from "../messages.js";

const ACTIVE_STATUSES = new Set([
  "QUEUED",
  "FETCHING",
  "INSPECTING",
  "PROCESSING",
  "EMBEDDING_SUBTITLE",
  "UPLOADING",
]);

bot.command("cancel", async (ctx) => {
  await clearSession(ctx.from!.id);
  const jobs = await listJobsForUser(ctx.from!.id, 50).catch(() => []);
  const active = jobs.filter((j) => ACTIVE_STATUSES.has(j.status));
  if (active.length === 0) {
    await ctx.reply(MSG.cancelNothing, {
      reply_markup: new InlineKeyboard().text("🔙 Menu", CB.BACK_MENU),
    });
    return;
  }
  for (const job of active) {
    await queueManager.cancelJob(job.dedupeKey).catch(() => undefined);
    await updateJobStatus(job.id, "CANCELLED");
  }
  await ctx.reply(`✅ Cancelled ${active.length} active download(s).`, {
    reply_markup: new InlineKeyboard().text("🔙 Menu", CB.BACK_MENU),
  });
});

/** /history — recent searches + jobs summary. */
bot.command("history", async (ctx) => {
  const jobs = await listJobsForUser(ctx.from!.id, 20).catch(() => []);
  if (jobs.length === 0) {
    await ctx.reply("📜 No history yet.", {
      reply_markup: new InlineKeyboard().text("🔙 Menu", CB.BACK_MENU),
    });
    return;
  }
  const lines = jobs.map((j) => {
    const ep = j.season !== null ? ` S${String(j.season).padStart(2, "0")}E${String(j.episode ?? 0).padStart(2, "0")}` : "";
    return `• ${j.title}${ep} — ${j.status}`;
  });
  await ctx.reply(`📜 RECENT DOWNLOADS\n\n${lines.join("\n")}`, {
    reply_markup: new InlineKeyboard().text("🔙 Menu", CB.BACK_MENU),
  });
});
