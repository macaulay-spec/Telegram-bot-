/**
 * Watch flow — fresh authorized playback info is requested from ZST on
 * every step; temporary signed URLs are never cached or stored.
 */

import { InlineKeyboard } from "grammy";
import type { BotContext } from "../sessionStorage.js";
import { getPlaybackInfo, hasPlayableUrl } from "../../services/zst/index.js";
import type { MediaItem, PlaybackInfo } from "../../services/zst/types.js";
import { CB } from "../callbackData.js";
import { qualityKeyboard } from "../keyboards/downloadOptions.js";
import { MSG } from "../messages.js";
import { userFacingError } from "../errorText.js";

export function episodeOpts(ctx: BotContext): { season?: number; episode?: number } {
  const season = ctx.session.selectedSeason;
  const episode = ctx.session.selectedEpisode;
  return season !== undefined && episode !== undefined ? { season, episode } : {};
}

/** Step 1: fetch fresh playback and show available qualities. */
export async function startQualityChoice(
  ctx: BotContext,
  action: "watch" | "download",
  editMessageId?: number,
): Promise<void> {
  const item = ctx.session.selectedMedia;
  if (!item) {
    await ctx.reply(MSG.invalidSelection);
    return;
  }
  const busy = editMessageId
    ? ctx.api.editMessageText(ctx.chat!.id, editMessageId, "⏳ Checking availability…").catch(() => undefined)
    : Promise.resolve();
  try {
    const info = await getPlaybackInfo(item, episodeOpts(ctx));
    if (!hasPlayableUrl(info)) {
      const text = MSG.noPlayback;
      if (editMessageId) await ctx.api.editMessageText(ctx.chat!.id, editMessageId, text).catch(() => undefined);
      else await ctx.reply(text);
      return;
    }
    ctx.session.pendingAction = action;
    ctx.session.pendingQuality = undefined;
    ctx.session.selectedSubtitle = undefined;

    const title = item.title;
    if (editMessageId) {
      await busy;
      await ctx.api.editMessageText(ctx.chat!.id, editMessageId, MSG.chooseQuality(title), {
        parse_mode: "HTML",
        reply_markup: qualityKeyboard(info.variants),
      });
    } else {
      await ctx.reply(MSG.chooseQuality(title), {
        parse_mode: "HTML",
        reply_markup: qualityKeyboard(info.variants),
      });
    }
  } catch (err) {
    const text = userFacingError(err);
    if (editMessageId) await ctx.api.editMessageText(ctx.chat!.id, editMessageId, text).catch(() => undefined);
    else await ctx.reply(text);
  }
}

/** Step 2: quality picked → watch link (or subtitle choice for downloads). */
export async function onQualitySelected(
  ctx: BotContext,
  quality: string,
  editMessageId?: number,
): Promise<void> {
  const item = ctx.session.selectedMedia;
  if (!item) {
    await ctx.reply(MSG.invalidSelection);
    return;
  }
  const action = ctx.session.pendingAction ?? "watch";
  const busy = editMessageId
    ? ctx.api.editMessageText(ctx.chat!.id, editMessageId, "⏳ Fetching link…").catch(() => undefined)
    : Promise.resolve();
  try {
    // Re-request fresh playback info — never reuse possibly-expired URLs.
    const info = await getPlaybackInfo(item, episodeOpts(ctx));
    const variant = pickVariant(info, quality);
    if (!variant) {
      const text = MSG.invalidSelection;
      if (editMessageId) await ctx.api.editMessageText(ctx.chat!.id, editMessageId, text).catch(() => undefined);
      else await ctx.reply(text);
      return;
    }
    ctx.session.selectedQuality = variant.quality;
    ctx.session.pendingQuality = variant.quality;

    if (action === "watch") {
      ctx.session.pendingAction = undefined;
      const keyboard = new InlineKeyboard().url("▶️ WATCH NOW", variant.url).row().text("🔙 Back", CB.BACK_MENU);
      const text = MSG.watchNow(item.title, variant.quality);
      if (editMessageId) {
        await busy;
        await ctx.api.editMessageText(ctx.chat!.id, editMessageId, text, {
          parse_mode: "HTML",
          reply_markup: keyboard,
        });
      } else {
        await ctx.reply(text, { parse_mode: "HTML", reply_markup: keyboard });
      }
      return;
    }

    // Download: move on to subtitle choice (only what the API offers).
    const { subtitleKeyboard } = await import("../keyboards/downloadOptions.js");
    const text = MSG.chooseSubtitle(item.title, variant.quality);
    if (editMessageId) {
      await busy;
      await ctx.api.editMessageText(ctx.chat!.id, editMessageId, text, {
        parse_mode: "HTML",
        reply_markup: subtitleKeyboard(info.subtitles),
      });
    } else {
      await ctx.reply(text, {
        parse_mode: "HTML",
        reply_markup: subtitleKeyboard(info.subtitles),
      });
    }
  } catch (err) {
    const text = userFacingError(err);
    if (editMessageId) await ctx.api.editMessageText(ctx.chat!.id, editMessageId, text).catch(() => undefined);
    else await ctx.reply(text);
  }
}

/** Match a quality label to a fresh variant (exact label, then resolution). */
export function pickVariant(info: PlaybackInfo, quality: string) {
  return (
    info.variants.find((v) => v.quality === quality) ??
    info.variants.find(
      (v) => v.resolution !== null && String(v.resolution) === quality.toLowerCase().replace(/p$/i, ""),
    ) ??
    null
  );
}

export type { MediaItem };
