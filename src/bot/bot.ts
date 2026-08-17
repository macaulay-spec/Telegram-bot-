/**
 * The grammY bot instance.
 */

import { Bot, session } from "grammy";
import { env } from "../config/env.js";
import { logger } from "../logger.js";
import { emptySession } from "../services/cache/session.js";
import { sessionStorage, type BotContext } from "./sessionStorage.js";

export const bot = new Bot<BotContext>(env.TELEGRAM_BOT_TOKEN);

bot.use(
  session({
    initial: emptySession,
    storage: sessionStorage,
  }),
);

// Global error boundary — never leak stack traces to users, always log.
bot.catch((err) => {
  const ctx = err.ctx;
  logger.error(
    {
      err: err.error instanceof Error ? err.error.message : String(err.error),
      updateId: ctx?.update.update_id,
      userId: ctx?.from?.id,
    },
    "Unhandled bot error",
  );
});
