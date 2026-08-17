/**
 * grammY session storage adapter backed by the Redis session store.
 */

import type { Context } from "grammy";
import { emptySession, getSession, saveSession } from "../services/cache/session.js";
import type { SessionState } from "../services/cache/session.js";

export interface SessionFlavor {
  session: SessionState;
}

export type BotContext = Context & SessionFlavor;

export const sessionStorage = {
  getSessionKey: (ctx: BotContext): string | undefined =>
    ctx.from ? String(ctx.from.id) : undefined,

  read: async (key: string): Promise<SessionState | undefined> => {
    const state = await getSession(Number(key));
    return Object.keys(state).length > 0 ? state : undefined;
  },

  write: async (key: string, value: SessionState): Promise<void> => {
    await saveSession(Number(key), value);
  },

  delete: async (key: string): Promise<void> => {
    await saveSession(Number(key), emptySession());
  },
} as const;
