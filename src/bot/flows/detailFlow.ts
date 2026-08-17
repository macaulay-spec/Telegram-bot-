/**
 * Detail flows — movie details, series details, season/episode selectors.
 * Everything is retrieved dynamically from ZST; nothing is assumed.
 */

import { InlineKeyboard } from "grammy";
import type { BotContext } from "../sessionStorage.js";
import {
  getMovieDetails,
  getSeriesDetails,
  getSeasons,
  getEpisodes,
} from "../../services/zst/index.js";
import type { MediaItem } from "../../services/zst/types.js";
import { CB } from "../callbackData.js";
import { seasonsKeyboard } from "../keyboards/seasons.js";
import { episodesKeyboard } from "../keyboards/episodes.js";
import {
  episodeDetailsText,
  movieDetailsText,
  seriesDetailsText,
} from "../formatters.js";
import { MSG } from "../messages.js";
import { userFacingError } from "../errorText.js";

export async function showMovieDetails(ctx: BotContext, item: MediaItem, editMessageId?: number): Promise<void> {
  const busy = editMessageId
    ? ctx.api.editMessageText(ctx.chat!.id, editMessageId, "⏳ Loading details…").catch(() => undefined)
    : Promise.resolve();

  try {
    const details = await getMovieDetails(item);
    ctx.session.selectedMedia = item;
    const keyboard = new InlineKeyboard()
      .text("▶️ Watch", CB.WATCH)
      .text("⬇️ Download", CB.DOWNLOAD)
      .row()
      .text("🔙 Back", CB.BACK_RESULTS);

    if (editMessageId) {
      await busy;
      await ctx.api.editMessageText(ctx.chat!.id, editMessageId, movieDetailsText(details), {
        parse_mode: "HTML",
        reply_markup: keyboard,
      });
    } else {
      await ctx.reply(movieDetailsText(details), { parse_mode: "HTML", reply_markup: keyboard });
    }
  } catch (err) {
    if (editMessageId) await ctx.api.editMessageText(ctx.chat!.id, editMessageId, userFacingError(err)).catch(() => undefined);
    else await ctx.reply(userFacingError(err));
  }
}

export async function showSeriesDetails(ctx: BotContext, item: MediaItem, editMessageId?: number): Promise<void> {
  const busy = editMessageId
    ? ctx.api.editMessageText(ctx.chat!.id, editMessageId, "⏳ Loading details…").catch(() => undefined)
    : Promise.resolve();
  try {
    const details = await getSeriesDetails(item);
    ctx.session.selectedMedia = item;
    ctx.session.selectedSeason = undefined;
    ctx.session.selectedEpisode = undefined;
    const keyboard = new InlineKeyboard().text("📺 Seasons", CB.BACK_SEASONS).text("🔙 Back", CB.BACK_RESULTS);

    if (editMessageId) {
      await busy;
      await ctx.api.editMessageText(ctx.chat!.id, editMessageId, seriesDetailsText(details), {
        parse_mode: "HTML",
        reply_markup: keyboard,
      });
    } else {
      await ctx.reply(seriesDetailsText(details), { parse_mode: "HTML", reply_markup: keyboard });
    }
  } catch (err) {
    if (editMessageId) await ctx.api.editMessageText(ctx.chat!.id, editMessageId, userFacingError(err)).catch(() => undefined);
    else await ctx.reply(userFacingError(err));
  }
}

export async function showSeasons(ctx: BotContext, editMessageId?: number): Promise<void> {
  const item = ctx.session.selectedMedia;
  if (!item) {
    await ctx.reply(MSG.invalidSelection);
    return;
  }
  const busy = editMessageId
    ? ctx.api.editMessageText(ctx.chat!.id, editMessageId, "⏳ Loading seasons…").catch(() => undefined)
    : Promise.resolve();
  try {
    const seasons = await getSeasons(item);
    if (editMessageId) {
      await busy;
      await ctx.api.editMessageText(ctx.chat!.id, editMessageId, MSG.seasonSelect(item.title), {
        parse_mode: "HTML",
        reply_markup: seasonsKeyboard(seasons),
      });
    } else {
      await ctx.reply(MSG.seasonSelect(item.title), {
        parse_mode: "HTML",
        reply_markup: seasonsKeyboard(seasons),
      });
    }
  } catch (err) {
    const text = userFacingError(err);
    if (editMessageId) await ctx.api.editMessageText(ctx.chat!.id, editMessageId, text).catch(() => undefined);
    else await ctx.reply(text);
  }
}

export async function showEpisodes(
  ctx: BotContext,
  season: number,
  opts: { page?: number; editMessageId?: number } = {},
): Promise<void> {
  const item = ctx.session.selectedMedia;
  if (!item) {
    await ctx.reply(MSG.invalidSelection);
    return;
  }
  const page = opts.page ?? 1;
  const edit = opts.editMessageId;
  const busy = edit
    ? ctx.api.editMessageText(ctx.chat!.id, edit, "⏳ Loading episodes…").catch(() => undefined)
    : Promise.resolve();
  try {
    const episodes = await getEpisodes(item, season);
    if (episodes.length === 0) {
      const text = MSG.noSeasons;
      if (edit) await ctx.api.editMessageText(ctx.chat!.id, edit, text).catch(() => undefined);
      else await ctx.reply(text);
      return;
    }
    ctx.session.selectedSeason = season;
    ctx.session.episodePage = page;
    if (edit) {
      await busy;
      await ctx.api.editMessageText(ctx.chat!.id, edit, MSG.episodesHeader(item.title, season), {
        parse_mode: "HTML",
        reply_markup: episodesKeyboard(episodes, { page }),
      });
    } else {
      await ctx.reply(MSG.episodesHeader(item.title, season), {
        parse_mode: "HTML",
        reply_markup: episodesKeyboard(episodes, { page }),
      });
    }
  } catch (err) {
    const text = userFacingError(err);
    if (edit) await ctx.api.editMessageText(ctx.chat!.id, edit, text).catch(() => undefined);
    else await ctx.reply(text);
  }
}

export async function showEpisodeDetails(
  ctx: BotContext,
  episodeNumber: number,
  editMessageId?: number,
): Promise<void> {
  const item = ctx.session.selectedMedia;
  const season = ctx.session.selectedSeason;
  if (!item || season === undefined) {
    await ctx.reply(MSG.invalidSelection);
    return;
  }
  const busy = editMessageId
    ? ctx.api.editMessageText(ctx.chat!.id, editMessageId, "⏳ Loading episode…").catch(() => undefined)
    : Promise.resolve();
  try {
    const episodes = await getEpisodes(item, season);
    const episode = episodes.find((e) => e.episode === episodeNumber);
    if (!episode) {
      if (editMessageId) await ctx.api.editMessageText(ctx.chat!.id, editMessageId, MSG.invalidSelection).catch(() => undefined);
      else await ctx.reply(MSG.invalidSelection);
      return;
    }
    ctx.session.selectedEpisode = episodeNumber;
    ctx.session.selectedEpisodeTitle = episode.title;
    ctx.session.selectedEpisodeOverview = episode.overview;
    const details = await getSeriesDetails(item);
    const keyboard = new InlineKeyboard()
      .text("▶️ Watch", CB.EP_WATCH)
      .text("⬇️ Download", CB.EP_DOWNLOAD)
      .row()
      .text("🔙 Episodes", CB.BACK_SEASONS);

    if (editMessageId) {
      await busy;
      await ctx.api.editMessageText(ctx.chat!.id, editMessageId, episodeDetailsText(details, season, episode), {
        parse_mode: "HTML",
        reply_markup: keyboard,
      });
    } else {
      await ctx.reply(episodeDetailsText(details, season, episode), {
        parse_mode: "HTML",
        reply_markup: keyboard,
      });
    }
  } catch (err) {
    if (editMessageId) await ctx.api.editMessageText(ctx.chat!.id, editMessageId, userFacingError(err)).catch(() => undefined);
    else await ctx.reply(userFacingError(err));
  }
}
