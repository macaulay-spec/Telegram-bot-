/**
 * Per-update middleware:
 *  - upserts the Telegram user
 *  - logs messages (kind/text only — never secrets)
 *  - enforces maintenance mode for non-admins
 *  - attaches admin flag to the context
 */

import { isAdmin } from "../../config/env.js";
import { upsertUser, logMessage } from "../../services/users/users.js";
import { isMaintenanceMode } from "../../services/admin/admin.js";
import type { BotContext } from "../sessionStorage.js";

declare module "grammy" {
  interface Context {
    /** whether the current user is an admin */
    isAdmin: boolean;
  }
}

export async function enrichContext(ctx: BotContext, next: () => Promise<void>): Promise<void> {
  if (ctx.from) {
    await upsertUser(ctx.from);
    if (ctx.message?.text) {
      await logMessage({
        telegramUserId: ctx.from.id,
        chatId: ctx.chat?.id,
        direction: "in",
        kind: "text",
        text: ctx.message.text.slice(0, 200),
      });
    } else if (ctx.callbackQuery?.data) {
      await logMessage({
        telegramUserId: ctx.from.id,
        chatId: ctx.chat?.id,
        direction: "in",
        kind: "callback",
        text: ctx.callbackQuery.data.slice(0, 200),
      });
    }
  }
  ctx.isAdmin = ctx.from ? isAdmin(ctx.from.id) : false;

  // Maintenance mode: non-admins get a notice and nothing else.
  if (!ctx.isAdmin && (await isMaintenanceMode())) {
    await ctx
      .reply("🛠 The bot is under maintenance. Please try again later.")
      .catch(() => undefined);
    return;
  }
  await next();
}
