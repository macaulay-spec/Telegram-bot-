/**
 * /admin — admin-only statistics and control actions (spec §30).
 * Gated by ADMIN_TELEGRAM_IDS; never visible to normal users.
 */

import { InlineKeyboard } from "grammy";
import { bot } from "../bot.js";
import {
  collectAdminStats,
  setMaintenanceMode,
  adminClearCache,
  adminPurgeExpired,
  getRecentErrors,
} from "../../services/admin/admin.js";
import { ffmpegAvailability } from "../../services/media/processor.js";
import { CB } from "../callbackData.js";
import { escapeHtml } from "../messages.js";
import { formatCapabilityReport, probeCapabilities } from "../../services/zst/index.js";

async function renderStats(ctx: import("../sessionStorage.js").BotContext, editMessageId?: number): Promise<void> {
  const stats = await collectAdminStats();
  const ff = await ffmpegAvailability().catch(() => ({ ffmpeg: false, ffprobe: false }));
  const text = [
    "🛠 <b>ADMIN</b>",
    "",
    `👥 Users: ${stats.users}`,
    `🔎 Searches: ${stats.searches}`,
    `⬇️ Downloads (tokens): ${stats.downloads}`,
    `⚙️ Active jobs: ${stats.activeJobs}`,
    `❌ Failed jobs: ${stats.failedJobs}`,
    `📥 Queue length: ${stats.queueLength}`,
    `🗄 Storage usage: ${(stats.storageUsageBytes / 1024 ** 3).toFixed(2)} GB`,
    `🎞 FFmpeg: ${ff.ffmpeg ? "✅" : "❌"} · FFprobe: ${ff.ffprobe ? "✅" : "❌"}`,
    `⏱ Last ZST latency: ${stats.apiLatencyMs === null ? "—" : `${stats.apiLatencyMs} ms`}`,
    `🛠 Maintenance: ${stats.maintenanceMode ? "ON" : "OFF"}`,
  ].join("\n");

  const keyboard = new InlineKeyboard()
    .text("🔄 Refresh", CB.ADMIN_STATS)
    .text("⚠️ Errors", CB.ADMIN_ERRORS)
    .row()
    .text(stats.maintenanceMode ? "✅ End maintenance" : "🛠 Maintenance ON", stats.maintenanceMode ? CB.ADMIN_MAINT_OFF : CB.ADMIN_MAINT_ON)
    .row()
    .text("🧹 Clear cache", CB.ADMIN_CLEAR_CACHE)
    .text("♻️ Purge expired", CB.ADMIN_PURGE)
    .row()
    .text("📡 ZST check", "admin:zstcheck")
    .text("🔙 Menu", CB.BACK_MENU);

  if (editMessageId) {
    await ctx.api.editMessageText(ctx.chat!.id, editMessageId, text, {
      parse_mode: "HTML",
      reply_markup: keyboard,
    }).catch(() => undefined);
  } else {
    await ctx.reply(text, { parse_mode: "HTML", reply_markup: keyboard });
  }
}

bot.command("admin", async (ctx) => {
  if (!ctx.isAdmin) {
    await ctx.reply("⛔️ This command is for admins only.");
    return;
  }
  await renderStats(ctx);
});

bot.callbackQuery(CB.ADMIN_STATS, async (ctx) => {
  if (!ctx.isAdmin) return ctx.answerCallbackQuery({ text: "Admins only", show_alert: false });
  await renderStats(ctx, ctx.callbackQuery.message?.message_id);
  await ctx.answerCallbackQuery();
});

bot.callbackQuery(CB.ADMIN_ERRORS, async (ctx) => {
  if (!ctx.isAdmin) return ctx.answerCallbackQuery({ text: "Admins only", show_alert: false });
  const errors = await getRecentErrors(10);
  const lines = errors.length
    ? errors.map((e) => `• <code>${escapeHtml(e.at)}</code> ${escapeHtml(e.error.slice(0, 80))}`).join("\n")
    : "No recorded errors. 🎉";
  await ctx.reply(`⚠️ RECENT ERRORS\n\n${lines}`, { parse_mode: "HTML" });
  await ctx.answerCallbackQuery();
});

bot.callbackQuery(CB.ADMIN_MAINT_ON, async (ctx) => {
  if (!ctx.isAdmin) return ctx.answerCallbackQuery({ text: "Admins only", show_alert: false });
  await setMaintenanceMode(true);
  await renderStats(ctx, ctx.callbackQuery.message?.message_id);
  await ctx.answerCallbackQuery({ text: "Maintenance mode ON" });
});

bot.callbackQuery(CB.ADMIN_MAINT_OFF, async (ctx) => {
  if (!ctx.isAdmin) return ctx.answerCallbackQuery({ text: "Admins only", show_alert: false });
  await setMaintenanceMode(false);
  await renderStats(ctx, ctx.callbackQuery.message?.message_id);
  await ctx.answerCallbackQuery({ text: "Maintenance mode OFF" });
});

bot.callbackQuery(CB.ADMIN_CLEAR_CACHE, async (ctx) => {
  if (!ctx.isAdmin) return ctx.answerCallbackQuery({ text: "Admins only", show_alert: false });
  await adminClearCache();
  await ctx.answerCallbackQuery({ text: "Cache cleared" });
});

bot.callbackQuery(CB.ADMIN_PURGE, async (ctx) => {
  if (!ctx.isAdmin) return ctx.answerCallbackQuery({ text: "Admins only", show_alert: false });
  const count = await adminPurgeExpired();
  await ctx.answerCallbackQuery({ text: `Purged ${count} expired download token(s)` });
});

bot.callbackQuery("admin:zstcheck", async (ctx) => {
  if (!ctx.isAdmin) return ctx.answerCallbackQuery({ text: "Admins only", show_alert: false });
  await ctx.answerCallbackQuery({ text: "Probing ZST API…" });
  const report = await probeCapabilities();
  await ctx.reply(`📡 ZST CAPABILITY CHECK\n\n<pre>${escapeHtml(formatCapabilityReport(report))}</pre>`, {
    parse_mode: "HTML",
  });
});
