/**
 * User registry — upserts Telegram users on every interaction.
 * Runs in degraded mode (no-op) when PostgreSQL is unavailable.
 */

import { db } from "../../database/client.js";

export interface TelegramUserLike {
  id: number;
  username?: string;
  first_name?: string;
  last_name?: string;
}

export async function upsertUser(user: TelegramUserLike): Promise<void> {
  await db.query(
    `INSERT INTO users (telegram_user_id, username, first_name, last_name, last_seen_at)
     VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (telegram_user_id) DO UPDATE
       SET username = EXCLUDED.username,
           first_name = EXCLUDED.first_name,
           last_name = EXCLUDED.last_name,
           last_seen_at = now()`,
    [user.id, user.username ?? null, user.first_name ?? null, user.last_name ?? null],
  );
}

export async function recordSearch(
  telegramUserId: number,
  query: string,
  resultCount: number,
): Promise<void> {
  const user = await db.query<{ id: string }>(
    "SELECT id FROM users WHERE telegram_user_id = $1",
    [telegramUserId],
  );
  const userId = user?.rows[0]?.id;
  if (!userId) return;
  await db.query(
    "INSERT INTO searches (user_id, query, result_count) VALUES ($1, $2, $3)",
    [userId, query, resultCount],
  );
}

export async function logMessage(entry: {
  telegramUserId?: number;
  chatId?: number;
  direction: "in" | "out";
  kind: string;
  text?: string;
  error?: string;
}): Promise<void> {
  await db.query(
    `INSERT INTO message_logs (telegram_user_id, chat_id, direction, kind, text, error)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      entry.telegramUserId ?? null,
      entry.chatId ?? null,
      entry.direction,
      entry.kind,
      entry.text?.slice(0, 4000) ?? null,
      entry.error?.slice(0, 4000) ?? null,
    ],
  );
}
