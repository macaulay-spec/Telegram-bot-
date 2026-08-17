/**
 * Playback service — authorized watch/download links.
 *
 * IMPORTANT: playback responses contain temporary/signed URLs. They are
 * NEVER cached (not even for seconds) and never stored permanently.
 * Callers always request fresh playback info from ZST.
 */

import { zstApi } from "./api.js";
import { ZstError } from "./types.js";
import type { MediaItem, PlaybackInfo } from "./types.js";

export async function getPlaybackInfo(
  item: MediaItem,
  opts: { season?: number; episode?: number } = {},
): Promise<PlaybackInfo> {
  try {
    return await zstApi.playback(item, opts);
  } catch (err) {
    if (err instanceof ZstError) throw err;
    throw new ZstError("Movie service is temporarily unavailable", "UNAVAILABLE", true);
  }
}

/** True when the API returns at least one authorized, playable variant. */
export function hasPlayableUrl(info: PlaybackInfo): boolean {
  return info.variants.length > 0 && info.variants.some((v) => v.url.length > 0);
}
