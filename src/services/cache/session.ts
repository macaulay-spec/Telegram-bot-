import { z } from "zod";
import { env } from "../../config/env.js";
import { redis } from "./redis.js";

/**
 * Short-lived per-user conversation state, stored in Redis with a TTL
 * (SESSION_TTL, 15 minutes by default). State is validated on every read;
 * invalid/expired state simply restarts the conversation.
 *
 * NOTE: playback URLs are NEVER stored here — only descriptors. Fresh
 * authorized URLs are always re-requested from ZST when needed.
 */

const mediaItemSchema = z
  .object({
    id: z.string(),
    type: z.enum(["movie", "series"]),
    title: z.string(),
    year: z.number().nullable(),
    rating: z.number().nullable(),
    genres: z.array(z.string()),
    overview: z.string().nullable(),
    posterUrl: z.string().nullable(),
    language: z.string().nullable(),
    detailPath: z.string().nullable(),
  })
  .strict();

export const sessionStateSchema = z.object({
  currentSearch: z.string().optional(),
  searchPage: z.number().int().min(1).default(1),
  searchTotalPages: z.number().int().min(1).default(1),
  searchResults: z.array(mediaItemSchema).max(50).optional(),
  searchTypeFilter: z.enum(["movie", "series"]).optional(),
  selectedMedia: mediaItemSchema.optional(),
  selectedSeason: z.number().int().min(1).optional(),
  episodePage: z.number().int().min(1).default(1),
  selectedEpisode: z.number().int().min(1).optional(),
  selectedEpisodeTitle: z.string().nullable().optional(),
  selectedEpisodeOverview: z.string().nullable().optional(),
  selectedQuality: z.string().optional(),
  selectedSubtitle: z.string().optional(),
  /** what happens after a quality is picked: watch or download */
  pendingAction: z.enum(["watch", "download"]).optional(),
  /** pending download confirmation: quality → subtitle step */
  pendingQuality: z.string().optional(),
  /** last message id edited in the flow (for message editing UX) */
  lastMessageId: z.number().int().optional(),
});

export type SessionState = z.infer<typeof sessionStateSchema>;
export type SessionMediaItem = z.infer<typeof mediaItemSchema>;

export type { SessionMediaItem as MediaItemInSession };

const keyFor = (telegramUserId: number) => `session:${telegramUserId}`;

/** A valid, empty session state (schema defaults applied). */
export function emptySession(): SessionState {
  return sessionStateSchema.parse({});
}

export async function getSession(telegramUserId: number): Promise<SessionState> {
  if (!redis.isConfigured()) return emptySession();
  try {
    const raw = await redis.get().get(keyFor(telegramUserId));
    if (!raw) return emptySession();
    const parsed = sessionStateSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : emptySession();
  } catch {
    return emptySession();
  }
}

export async function saveSession(
  telegramUserId: number,
  state: SessionState,
): Promise<void> {
  if (!redis.isConfigured()) return;
  try {
    const parsed = sessionStateSchema.safeParse(state);
    const value = parsed.success ? parsed.data : {};
    await redis
      .get()
      .set(keyFor(telegramUserId), JSON.stringify(value), "EX", env.SESSION_TTL);
  } catch {
    // Session persistence is best-effort; never break the conversation.
  }
}

export async function touchSession(telegramUserId: number): Promise<void> {
  if (!redis.isConfigured()) return;
  try {
    await redis.get().expire(keyFor(telegramUserId), env.SESSION_TTL);
  } catch {
    /* noop */
  }
}

export async function clearSession(telegramUserId: number): Promise<void> {
  if (!redis.isConfigured()) return;
  try {
    await redis.get().del(keyFor(telegramUserId));
  } catch {
    /* noop */
  }
}
