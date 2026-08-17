/**
 * Subtitle service — English subtitles are preferred when available,
 * but ONLY languages actually returned by the API are ever offered.
 */

import { getPlaybackInfo } from "./playback.js";
import { preferEnglishSubtitles } from "./mapper.js";
import type { MediaItem, SubtitleTrack } from "./types.js";

export async function listSubtitles(
  item: MediaItem,
  opts: { season?: number; episode?: number } = {},
): Promise<SubtitleTrack[]> {
  const info = await getPlaybackInfo(item, opts);
  return info.subtitles;
}

export function pickPreferredSubtitle(subtitles: SubtitleTrack[]): SubtitleTrack | null {
  return preferEnglishSubtitles(subtitles);
}
