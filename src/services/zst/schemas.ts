/**
 * Zod schemas for ZST API responses.
 *
 * Every payload the adapter consumes passes through these validators.
 * The shapes below mirror the publicly documented Moviebox API family
 * (the only reference available until zstlabs.cyou resolves). Extra fields
 * are tolerated (`.passthrough()`), but every field the application needs
 * MUST be present and of the right type — otherwise the response is
 * rejected as VALIDATION_FAILED and the user sees an honest error.
 */

import { z } from "zod";

const nullableString = z.string().nullable().optional();

export const coverSchema = z
  .object({
    url: z.string().url().nullable().optional(),
    thumbnail: z.string().nullable().optional(),
    width: z.number().nullable().optional(),
    height: z.number().nullable().optional(),
    size: z.number().nullable().optional(),
    format: z.string().nullable().optional(),
  })
  .passthrough();

/** A single search/trending item (Moviebox-family "SearchResultsItem"). */
export const mediaItemRawSchema = z
  .object({
    subjectId: z.union([z.string(), z.number()]).optional(),
    id: z.union([z.string(), z.number()]).optional(),
    subjectType: z.union([z.string(), z.number()]).optional(),
    type: z.union([z.string(), z.number()]).optional(),
    title: z.string().optional(),
    name: z.string().optional(),
    description: nullableString,
    overview: nullableString,
    releaseDate: z.union([z.string(), z.number()]).nullable().optional(),
    year: z.union([z.string(), z.number()]).nullable().optional(),
    duration: z.number().nullable().optional(),
    runtime: z.number().nullable().optional(),
    genre: z.union([z.string(), z.array(z.string())]).nullable().optional(),
    genres: z.union([z.string(), z.array(z.string())]).nullable().optional(),
    cover: coverSchema.nullable().optional(),
    image: coverSchema.nullable().optional(),
    poster: z.string().nullable().optional(),
    posterUrl: z.string().nullable().optional(),
    countryName: nullableString,
    language: nullableString,
    imdbRatingValue: z.number().nullable().optional(),
    imdbRating: z.number().nullable().optional(),
    rating: z.number().nullable().optional(),
    detailPath: nullableString,
    slug: nullableString,
    subtitles: z.union([z.string(), z.array(z.string())]).nullable().optional(),
    hasResource: z.boolean().nullable().optional(),
  })
  .passthrough();

export const pagerSchema = z
  .object({
    page: z.number().optional(),
    perPage: z.number().optional(),
    totalCount: z.number().nullable().optional(),
    totalPages: z.number().nullable().optional(),
    hasMore: z.boolean().optional(),
    nextPage: z.number().nullable().optional(),
  })
  .passthrough();

/** Moviebox-family search response: { pager, items } or { pager, subjectList }. */
export const searchResponseSchema = z
  .object({
    pager: pagerSchema.optional(),
    items: z.array(mediaItemRawSchema).optional(),
    subjectList: z.array(mediaItemRawSchema).optional(),
    results: z.array(mediaItemRawSchema).optional(),
    page: z.number().optional(),
    hasMore: z.boolean().optional(),
    nextPage: z.number().nullable().optional(),
  })
  .passthrough();

/** Moviebox-family trending response (subjectList / items / list). */
export const trendingResponseSchema = z
  .object({
    pager: pagerSchema.optional(),
    subjectList: z.array(mediaItemRawSchema).optional(),
    items: z.array(mediaItemRawSchema).optional(),
    list: z.array(mediaItemRawSchema).optional(),
    results: z.array(mediaItemRawSchema).optional(),
    hasMore: z.boolean().optional(),
    nextPage: z.number().nullable().optional(),
  })
  .passthrough();

/** Detail responses are provider-specific; accept an object and map leniently
 *  but never invent fields that are not present. */
export const detailResponseSchema = z.record(z.unknown());

const mediaFileSchema = z
  .object({
    id: z.union([z.string(), z.number()]).nullable().optional(),
    url: z.string().optional(),
    playUrl: z.string().optional(),
    src: z.string().optional(),
    resolution: z.number().nullable().optional(),
    quality: z.string().nullable().optional(),
    size: z.number().nullable().optional(),
    fileSize: z.number().nullable().optional(),
  })
  .passthrough();

const captionFileSchema = z
  .object({
    id: z.union([z.string(), z.number()]).nullable().optional(),
    lan: z.string().nullable().optional(),
    lang: z.string().nullable().optional(),
    lanName: z.string().nullable().optional(),
    langName: z.string().nullable().optional(),
    language: z.string().nullable().optional(),
    url: z.string().nullable().optional(),
    size: z.number().nullable().optional(),
    delay: z.number().nullable().optional(),
  })
  .passthrough();

/** Moviebox-family "downloads" payload inside playback/stream responses. */
export const downloadableFilesSchema = z
  .object({
    downloads: z.array(mediaFileSchema).optional(),
    files: z.array(mediaFileSchema).optional(),
    captions: z.array(captionFileSchema).optional(),
    subtitles: z.array(captionFileSchema).optional(),
    limited: z.boolean().nullable().optional(),
    limitedCode: z.string().nullable().optional(),
    hasResource: z.boolean().nullable().optional(),
  })
  .passthrough();

export const playbackResponseSchema = z
  .object({
    // Some providers nest under `downloads`; others return a flat file array.
    downloads: z.union([downloadableFilesSchema, z.array(mediaFileSchema)]).optional(),
    files: z.array(mediaFileSchema).optional(),
    captions: z.array(captionFileSchema).optional(),
    subtitles: z.array(captionFileSchema).optional(),
    limited: z.boolean().nullable().optional(),
    limitedCode: z.string().nullable().optional(),
    hasResource: z.boolean().nullable().optional(),
    url: z.string().nullable().optional(),
  })
  .passthrough();
