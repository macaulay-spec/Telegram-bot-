/**
 * Download flow — enqueues a media-processing job.
 *
 * NEVER processes media inside the Telegram handler: a BullMQ job is
 * created and the worker does the heavy lifting (spec §19).
 */

import type { BotContext } from "../sessionStorage.js";
import { logger } from "../../logger.js";
import { getPlaybackInfo } from "../../services/zst/index.js";
import type { MediaItem } from "../../services/zst/types.js";
import { mediaDedupeKey, queueManager } from "../../services/queue/queues.js";
import { countActiveJobsForUser, createJobRecord } from "../../services/jobs/jobs.js";
import { trackActiveJob } from "../../services/cache/rateLimit.js";
import { MSG } from "../messages.js";
import { userFacingError } from "../errorText.js";
import { episodeOpts, pickVariant } from "./watchFlow.js";
import { env } from "../../config/env.js";

export async function startDownload(
  ctx: BotContext,
  subtitleLang: string,
  editMessageId?: number,
): Promise<void> {
  const item = ctx.session.selectedMedia;
  const quality = ctx.session.pendingQuality ?? ctx.session.selectedQuality;
  if (!item || !quality) {
    await ctx.reply(MSG.invalidSelection);
    return;
  }
  const busy = editMessageId
    ? ctx.api.editMessageText(ctx.chat!.id, editMessageId, "⏳ Preparing your download…").catch(() => undefined)
    : Promise.resolve();
  try {
    // Per-user active job limit.
    const active = await countActiveJobsForUser(ctx.from!.id);
    if (active >= env.MAX_USER_ACTIVE_JOBS) {
      const text = `⚠️ You already have ${active} active download(s).\nWait for them to finish or use /cancel.`;
      if (editMessageId) await ctx.api.editMessageText(ctx.chat!.id, editMessageId, text).catch(() => undefined);
      else await ctx.reply(text);
      return;
    }

    // Fresh authorized URLs (temporary — captured for the queue, re-resolved
    // by the worker if they expire before processing starts).
    const info = await getPlaybackInfo(item, episodeOpts(ctx));
    const variant = pickVariant(info, quality);
    if (!variant) {
      const text = MSG.invalidSelection;
      if (editMessageId) await ctx.api.editMessageText(ctx.chat!.id, editMessageId, text).catch(() => undefined);
      else await ctx.reply(text);
      return;
    }
    const subtitle =
      subtitleLang === "none"
        ? null
        : info.subtitles.find((s) => s.lang === subtitleLang) ?? null;
    const subtitleLabel = subtitle ? subtitle.langName : "None";

    if (!queueManager.isConfigured()) {
      const text = "⚠️ The processing queue is not configured on this deployment yet.";
      if (editMessageId) await ctx.api.editMessageText(ctx.chat!.id, editMessageId, text).catch(() => undefined);
      else await ctx.reply(text);
      return;
    }

    const payload = {
      telegramUserId: ctx.from!.id,
      mediaId: item.id,
      mediaType: item.type,
      title: item.title,
      detailPath: item.detailPath,
      season: episodeOpts(ctx).season ?? null,
      episode: episodeOpts(ctx).episode ?? null,
      quality: variant.quality,
      subtitle: subtitle ? subtitle.lang : "none",
      variantUrl: variant.url,
      subtitleUrl: subtitle?.url ?? null,
    };

    const dedupeKey = mediaDedupeKey(payload);
    const jobRecordId = await createJobRecord({
      telegramUserId: ctx.from!.id,
      mediaId: item.id,
      mediaType: item.type,
      title: item.title,
      season: payload.season,
      episode: payload.episode,
      quality: variant.quality,
      subtitle: payload.subtitle,
      dedupeKey,
    });

    const { jobId, enqueued } = await queueManager.enqueueMediaJob(payload);
    await trackActiveJob(ctx.from!.id, jobId);
    ctx.session.pendingAction = undefined;
    ctx.session.pendingQuality = undefined;
    logger.debug({ jobRecordId, bullJobId: jobId }, "Media job enqueued");

    const text = MSG.queued(item.title, variant.quality, subtitleLabel);
    if (editMessageId) {
      await busy;
      await ctx.api.editMessageText(ctx.chat!.id, editMessageId, text, {
        parse_mode: "HTML",
      });
    } else {
      await ctx.reply(text, { parse_mode: "HTML" });
    }
    if (!enqueued) {
      await ctx.reply("ℹ️ An identical job was already in the queue — it will be reused.");
    }
  } catch (err) {
    const text = userFacingError(err);
    if (editMessageId) await ctx.api.editMessageText(ctx.chat!.id, editMessageId, text).catch(() => undefined);
    else await ctx.reply(text);
  }
}

export type { MediaItem };
