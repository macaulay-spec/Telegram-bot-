/**
 * Central inline-callback dispatcher. All callback data follows the
 * conventions in callbackData.ts; unknown/expired data is answered
 * honestly ("option no longer available").
 */

import { bot } from "../bot.js";
import type { BotContext } from "../sessionStorage.js";
import { CB, episodeData, episodeNavData, jobCancelData, jobLinkData, navData, parseData, qualityData, seasonData, selData, subtitleData } from "../callbackData.js";
import { mainMenuKeyboard } from "../keyboards/mainMenu.js";
import { MSG } from "../messages.js";
import { runSearchFlow } from "../flows/searchFlow.js";
import { runBrowseFlow } from "../flows/browseFlow.js";
import {
  showEpisodeDetails,
  showEpisodes,
  showMovieDetails,
  showSeasons,
  showSeriesDetails,
} from "../flows/detailFlow.js";
import { onQualitySelected, startQualityChoice } from "../flows/watchFlow.js";
import { startDownload } from "../flows/downloadFlow.js";
import { showMyDownloads, sendJobLink } from "../commands/mydownloads.js";
import { listJobsForUser, updateJobStatus } from "../../services/jobs/jobs.js";
import { queueManager } from "../../services/queue/queues.js";

const editId = (ctx: BotContext): number | undefined => ctx.callbackQuery?.message?.message_id;

/** Pick an item from the stored results list by kind + index. */
function pickResult(ctx: BotContext, kind: string, index: number) {
  const items = ctx.session.searchResults;
  if (!items) return null;
  const page = ctx.session.searchPage;
  const pageStart = (page - 1) * 5;
  const localIndex = index - pageStart;
  if (localIndex < 0 || localIndex >= items.length) return null;
  return items[localIndex];
}

// ---- main menu ------------------------------------------------------------

bot.callbackQuery(CB.MAIN_SEARCH, async (ctx) => {
  ctx.session.searchTypeFilter = undefined;
  await ctx.reply(MSG.askSearch);
  await ctx.answerCallbackQuery();
});

bot.callbackQuery(CB.MAIN_TRENDING, async (ctx) => {
  await runBrowseFlow(ctx, "trending", 1);
  await ctx.answerCallbackQuery();
});

bot.callbackQuery(CB.MAIN_LATEST, async (ctx) => {
  await runBrowseFlow(ctx, "latest", 1);
  await ctx.answerCallbackQuery();
});

bot.callbackQuery(CB.MAIN_MOVIES, async (ctx) => {
  ctx.session.searchTypeFilter = "movie";
  await ctx.reply(MSG.askMovies);
  await ctx.answerCallbackQuery();
});

bot.callbackQuery(CB.MAIN_SERIES, async (ctx) => {
  ctx.session.searchTypeFilter = "series";
  await ctx.reply(MSG.askSeries);
  await ctx.answerCallbackQuery();
});

bot.callbackQuery(CB.MAIN_DOWNLOADS, async (ctx) => {
  await showMyDownloads(ctx);
  await ctx.answerCallbackQuery();
});

bot.callbackQuery(CB.MAIN_HELP, async (ctx) => {
  await ctx.reply(MSG.help, { parse_mode: "HTML", reply_markup: mainMenuKeyboard() });
  await ctx.answerCallbackQuery();
});

bot.callbackQuery(CB.BACK_MENU, async (ctx) => {
  ctx.session.selectedMedia = undefined;
  ctx.session.pendingAction = undefined;
  await ctx.api.editMessageText(ctx.chat!.id, editId(ctx)!, MSG.start, {
    parse_mode: "HTML",
    reply_markup: mainMenuKeyboard(),
  }).catch(() => undefined);
  await ctx.answerCallbackQuery();
});

// ---- results selection + pagination ----------------------------------------

for (const kind of ["search", "trending", "latest"] as const) {
  bot.callbackQuery(new RegExp(`^sel:${kind}:(\\d+)$`), async (ctx) => {
    const match = new RegExp(`^sel:${kind}:(\\d+)$`).exec(ctx.callbackQuery.data);
    const index = Number(match?.[1]);
    const item = pickResult(ctx, kind, index);
    if (!item) {
      await ctx.answerCallbackQuery({ text: "That option is no longer available." });
      return;
    }
    ctx.session.selectedMedia = item;
    if (item.type === "series") await showSeriesDetails(ctx, item, editId(ctx));
    else await showMovieDetails(ctx, item, editId(ctx));
    await ctx.answerCallbackQuery();
  });

  bot.callbackQuery(new RegExp(`^nav:${kind}:(\\d+)$`), async (ctx) => {
    const match = new RegExp(`^nav:${kind}:(\\d+)$`).exec(ctx.callbackQuery.data);
    const page = Number(match?.[1]);
    if (kind === "search") {
      const query = ctx.session.currentSearch;
      if (!query) {
        await ctx.answerCallbackQuery({ text: "Search expired — please search again." });
        return;
      }
      await runSearchFlow(ctx, query, { type: ctx.session.searchTypeFilter, page });
    } else {
      await runBrowseFlow(ctx, kind, page, editId(ctx));
    }
    await ctx.answerCallbackQuery();
  });
}

// ---- back navigation ---------------------------------------------------------

bot.callbackQuery(CB.BACK_RESULTS, async (ctx) => {
  const items = ctx.session.searchResults;
  if (!items) {
    await ctx.reply(MSG.invalidSelection, { reply_markup: mainMenuKeyboard() });
    await ctx.answerCallbackQuery();
    return;
  }
  const kind: "search" | "trending" | "latest" = ctx.session.currentSearch ? "search" : "trending";
  const totalPages = ctx.session.searchTotalPages;
  const page = ctx.session.searchPage;
  const header = kind === "search" ? MSG.searchHeader(ctx.session.currentSearch!) : kind === "trending" ? "🔥 TRENDING NOW" : "🆕 LATEST";
  const { resultsKeyboard } = await import("../keyboards/searchResults.js");
  await ctx.api.editMessageText(ctx.chat!.id, editId(ctx)!, header, {
    parse_mode: "HTML",
    reply_markup: resultsKeyboard(items, { kind, page, totalPages }),
  }).catch(() => ctx.reply(MSG.invalidSelection, { reply_markup: mainMenuKeyboard() }));
  await ctx.answerCallbackQuery();
});

// ---- seasons / episodes -------------------------------------------------------

bot.callbackQuery(CB.BACK_SEASONS, async (ctx) => {
  await showSeasons(ctx, editId(ctx));
  await ctx.answerCallbackQuery();
});

bot.callbackQuery(new RegExp(`^season:(\\d+)$`), async (ctx) => {
  const match = new RegExp(`^season:(\\d+)$`).exec(ctx.callbackQuery.data);
  const season = Number(match?.[1]);
  ctx.session.episodePage = 1;
  await showEpisodes(ctx, season, { page: 1, editMessageId: editId(ctx) });
  await ctx.answerCallbackQuery();
});

bot.callbackQuery(new RegExp(`^ep:(\\d+)$`), async (ctx) => {
  const match = new RegExp(`^ep:(\\d+)$`).exec(ctx.callbackQuery.data);
  const episode = Number(match?.[1]);
  await showEpisodeDetails(ctx, episode, editId(ctx));
  await ctx.answerCallbackQuery();
});

bot.callbackQuery(new RegExp(`^epnav:(\\d+)$`), async (ctx) => {
  const match = new RegExp(`^epnav:(\\d+)$`).exec(ctx.callbackQuery.data);
  const page = Number(match?.[1]);
  const season = ctx.session.selectedSeason;
  if (season === undefined) {
    await ctx.answerCallbackQuery({ text: "Please select a season first." });
    return;
  }
  await showEpisodes(ctx, season, { page, editMessageId: editId(ctx) });
  await ctx.answerCallbackQuery();
});

// ---- watch / download ----------------------------------------------------------

bot.callbackQuery(CB.WATCH, async (ctx) => {
  await startQualityChoice(ctx, "watch", editId(ctx));
  await ctx.answerCallbackQuery();
});

bot.callbackQuery(CB.DOWNLOAD, async (ctx) => {
  await startQualityChoice(ctx, "download", editId(ctx));
  await ctx.answerCallbackQuery();
});

bot.callbackQuery(CB.EP_WATCH, async (ctx) => {
  await startQualityChoice(ctx, "watch", editId(ctx));
  await ctx.answerCallbackQuery();
});

bot.callbackQuery(CB.EP_DOWNLOAD, async (ctx) => {
  await startQualityChoice(ctx, "download", editId(ctx));
  await ctx.answerCallbackQuery();
});

// quality: `q:<sanitized-label>`
bot.callbackQuery(/^q:.+$/, async (ctx) => {
  const label = parseData(ctx.callbackQuery.data).args.join(":");
  if (!label) {
    await ctx.answerCallbackQuery({ text: "Invalid option." });
    return;
  }
  await onQualitySelected(ctx, label, editId(ctx));
  await ctx.answerCallbackQuery();
});

// subtitle: `sub:<lang>` — starts the download
bot.callbackQuery(/^sub:.+$/, async (ctx) => {
  const lang = parseData(ctx.callbackQuery.data).args.join(":");
  if (!lang) {
    await ctx.answerCallbackQuery({ text: "Invalid option." });
    return;
  }
  await startDownload(ctx, lang, editId(ctx));
  await ctx.answerCallbackQuery();
});

// ---- downloads ----------------------------------------------------------------

bot.callbackQuery(CB.JOBS_REFRESH, async (ctx) => {
  await showMyDownloads(ctx, editId(ctx));
  await ctx.answerCallbackQuery();
});

bot.callbackQuery(/^jobcancel:.+$/, async (ctx) => {
  const prefix = parseData(ctx.callbackQuery.data).args.join(":");
  const jobs = await listJobsForUser(ctx.from!.id, 50).catch(() => []);
  const job = jobs.find((j) => j.id.startsWith(prefix));
  if (!job) {
    await ctx.answerCallbackQuery({ text: "Job not found." });
    return;
  }
  await queueManager.cancelJob(job.dedupeKey).catch(() => undefined);
  await updateJobStatus(job.id, "CANCELLED");
  await showMyDownloads(ctx, editId(ctx));
  await ctx.answerCallbackQuery({ text: "Job cancelled." });
});

bot.callbackQuery(/^joblink:.+$/, async (ctx) => {
  const prefix = parseData(ctx.callbackQuery.data).args.join(":");
  await sendJobLink(ctx, prefix);
  await ctx.answerCallbackQuery();
});

// Silence any unknown callback data.
bot.on("callback_query:data", async (ctx) => {
  await ctx.answerCallbackQuery({ text: "That option is no longer available.", show_alert: false });
});

// Re-export builders so other modules can import from one place.
export { selData, navData, seasonData, episodeData, episodeNavData, qualityData, subtitleData, jobCancelData, jobLinkData };
