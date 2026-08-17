/**
 * /mydownloads — the user's media jobs with status + actions.
 */

import { InlineKeyboard } from "grammy";
import { bot } from "../bot.js";
import { listJobsForUser } from "../../services/jobs/jobs.js";
import { prepareDelivery } from "../../services/delivery/delivery.js";
import { CB, jobCancelData, jobLinkData } from "../callbackData.js";
import { MSG, escapeHtml, formatSize } from "../messages.js";

const STATUS_ICON: Record<string, string> = {
  QUEUED: "⏳",
  FETCHING: "⏳",
  INSPECTING: "🔍",
  PROCESSING: "⚙️",
  EMBEDDING_SUBTITLE: "📝",
  UPLOADING: "📤",
  READY: "✅",
  FAILED: "❌",
  EXPIRED: "♻️",
  CANCELLED: "🚫",
};

export async function showMyDownloads(ctx: import("../sessionStorage.js").BotContext, editMessageId?: number): Promise<void> {
  const jobs = await listJobsForUser(ctx.from!.id, 10).catch(() => []);
  if (jobs.length === 0) {
    const text = MSG.jobsEmpty;
    if (editMessageId) await ctx.api.editMessageText(ctx.chat!.id, editMessageId, text).catch(() => undefined);
    else await ctx.reply(text, { reply_markup: new InlineKeyboard().text("🔙 Menu", CB.BACK_MENU) });
    return;
  }
  const lines = jobs.map((job) => {
    const icon = STATUS_ICON[job.status] ?? "•";
    const ep = job.season !== null ? ` S${String(job.season).padStart(2, "0")}E${String(job.episode ?? 0).padStart(2, "0")}` : "";
    const details = [job.quality || "", job.subtitle && job.subtitle !== "none" ? `🇬🇧 ${job.subtitle}` : ""]
      .filter(Boolean)
      .join(" · ");
    return `${icon} <b>${escapeHtml(job.title)}</b>${ep}\n    ${escapeHtml(job.status)}${details ? ` · ${escapeHtml(details)}` : ""}${job.error ? `\n    ⚠️ ${escapeHtml(job.error.slice(0, 60))}` : ""}`;
  });
  const text = `📥 MY DOWNLOADS\n\n${lines.join("\n\n")}`;

  const keyboard = new InlineKeyboard();
  for (const job of jobs) {
    if (job.status === "READY") {
      keyboard.text("⬇️ Get link", jobLinkData(job.id)).row();
    } else if (!["FAILED", "EXPIRED", "CANCELLED"].includes(job.status)) {
      keyboard.text(`🚫 Cancel "${job.title.slice(0, 20)}"`, jobCancelData(job.id)).row();
    }
  }
  keyboard.text("🔙 Menu", CB.BACK_MENU);

  if (editMessageId) {
    await ctx.api.editMessageText(ctx.chat!.id, editMessageId, text, {
      parse_mode: "HTML",
      reply_markup: keyboard,
    }).catch(() => undefined);
  } else {
    await ctx.reply(text, { parse_mode: "HTML", reply_markup: keyboard });
  }
}

bot.command("mydownloads", async (ctx) => {
  await showMyDownloads(ctx);
});

/** Regenerate a secure download link for a READY job. */
export async function sendJobLink(ctx: import("../sessionStorage.js").BotContext, jobIdPrefix: string): Promise<void> {
  const jobs = await listJobsForUser(ctx.from!.id, 50).catch(() => []);
  const job = jobs.find((j) => j.id.startsWith(jobIdPrefix));
  if (!job || job.status !== "READY" || !job.storageKey) {
    await ctx.reply(MSG.invalidSelection);
    return;
  }
  const delivery = await prepareDelivery({
    jobId: job.id,
    telegramUserId: ctx.from!.id,
    storageKey: job.storageKey,
    mediaId: job.mediaId,
    title: job.title,
    quality: job.quality,
    subtitle: job.subtitle,
    sizeBytes: job.sizeBytes ?? 0,
  });
  const keyboard = new InlineKeyboard().url("⬇️ Download", delivery.downloadUrl!).row().text("🔙 Back", CB.JOBS_REFRESH);
  await ctx.reply(
    MSG.ready(job.title, job.quality, job.subtitle || "None", formatSize(job.sizeBytes ?? 0), "Tap below to download."),
    { parse_mode: "HTML", reply_markup: keyboard },
  );
}
