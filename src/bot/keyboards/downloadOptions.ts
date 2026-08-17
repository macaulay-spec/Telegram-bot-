import { InlineKeyboard } from "grammy";
import type { MediaVariant, SubtitleTrack } from "../../services/zst/types.js";
import { CB, qualityData, subtitleData } from "../callbackData.js";

/**
 * Quality chooser — only qualities actually returned by the API are shown.
 */
export function qualityKeyboard(variants: MediaVariant[]): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  const seen = new Set<string>();
  for (const variant of variants) {
    if (seen.has(variant.quality)) continue;
    seen.add(variant.quality);
    keyboard.text(`🎞 ${variant.quality}`, qualityData(variant.quality)).row();
  }
  if (seen.size === 0) {
    keyboard.text("🚫 No qualities available", CB.BACK_MENU);
  }
  keyboard.text("🔙 Back", CB.BACK_MENU);
  return keyboard;
}

/**
 * Subtitle chooser — only languages actually available, English preferred
 * (it is listed first when present). "None" is always an option.
 */
export function subtitleKeyboard(subtitles: SubtitleTrack[]): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  const englishFirst = [...subtitles].sort((a, b) => {
    const aEn = a.lang === "en" ? 0 : 1;
    const bEn = b.lang === "en" ? 0 : 1;
    return aEn - bEn;
  });
  const seen = new Set<string>();
  for (const subtitle of englishFirst) {
    if (seen.has(subtitle.lang)) continue;
    seen.add(subtitle.lang);
    keyboard.text(`🇬🇧 ${subtitle.langName}${subtitle.lang === "en" ? " ✓" : ""}`, subtitleData(subtitle.lang)).row();
  }
  keyboard.text("🚫 None", CB.SUB_NONE);
  return keyboard;
}
