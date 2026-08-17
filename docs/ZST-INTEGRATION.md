# ZST Labs MovieBox API — integration guide

## Status

At build time the official ZST documentation site (`zstlabs.cyou`) did **not
resolve** (NXDOMAIN). The spec mandates: *do not invent the API, do not
fabricate endpoints/fields.* Therefore:

1. The adapter is **strict**: every response passes through Zod schemas
   (`src/services/zst/schemas.ts`) and is mapped to domain types
   (`src/services/zst/mapper.ts`). Anything unexpected → `VALIDATION_FAILED`
   → honest user-facing error. Nothing is guessed.
2. All endpoint paths, parameter names and auth live in **one file**:
   `src/services/zst/contract.ts`. The defaults are grounded in the publicly
   documented Moviebox API family and are marked with their source:
   - `zst-docs` — confirmed from official ZST documentation (none yet)
   - `moviebox-family-reference` — documented Moviebox family endpoints
   - `unconfirmed` — placeholder that must be confirmed
3. You can override anything at runtime with `ZST_ENDPOINTS_JSON` — no code
   changes needed.

## Confirming the contract (once zstlabs.cyou resolves)

```bash
ZST_API_BASE_URL=https://api.zstlabs.cyou ZST_API_KEY=zv_live_… \
npm run contract:check
```

The tool prints every configured endpoint and probes the live API, reporting
`✅ ok / ❌ failed / ⏭️ skipped` per capability. Fix whatever failed using
either method below. The admin panel (`/admin` → “📡 ZST check”) runs the same
probe from inside the bot.

## Overriding endpoints

### Method A — edit `src/services/zst/contract.ts`

Change `defaultContract.endpoints.*` and `defaultContract.params.*`, then set
`source: "zst-docs"` once confirmed. This is the canonical location.

### Method B — `ZST_ENDPOINTS_JSON` (no code changes)

```bash
export ZST_ENDPOINTS_JSON='{
  "bearerAuth": true,
  "apiKeyHeader": "authorization",
  "apiKeyQueryParam": null,
  "responseEnvelope": "data",
  "params": { "query": "q", "page": "page", "perPage": "perPage",
              "subjectId": "id", "detailPath": "detail_path",
              "season": "season", "episode": "episode" },
  "endpoints": {
    "search":      { "method": "GET",  "path": "/search",           "source": "zst-docs" },
    "trending":    { "method": "GET",  "path": "/home/trending",    "source": "zst-docs" },
    "latest":      { "method": "GET",  "path": "/latest",           "source": "zst-docs" },
    "movieDetail": { "method": "GET",  "path": "/detail/{detailPath}", "source": "zst-docs" },
    "seriesDetail":{ "method": "GET",  "path": "/detail/{detailPath}", "source": "zst-docs" },
    "playback":    { "method": "GET",  "path": "/api/stream/{subjectId}", "source": "zst-docs" },
    "seasons":     null,
    "episodes":    null,
    "subtitles":   null
  }
}'
```

Path placeholders supported: `{subjectId}`, `{detailPath}`, `{season}`,
`{episode}`. They map onto the query-param names in `params` when the
endpoint does not use them as path placeholders.

`null` for `seasons`/`episodes`/`subtitles` means "embedded in another
response" (detail / playback). If ZST exposes dedicated endpoints, define
them here and the bot will use them automatically.

## Response shapes the adapter expects

The default schemas mirror the documented Moviebox API family. If ZST differs,
edit `src/services/zst/schemas.ts` — the mappers tolerate extra fields
(`.passthrough()`) but require the fields listed below (aliases in the
schemas are generous: `title/name`, `subjectId/id`, `subjectType/type`, …).

### Search / trending / latest

```jsonc
{
  "pager": { "page": 1, "perPage": 10, "totalCount": 128, "hasMore": true, "nextPage": 2 },
  "items": [   // or "subjectList" / "results" / "list"
    {
      "subjectId": "…", "subjectType": 1,      // 1 = movie, 2 = series
      "title": "…", "description": "…",
      "releaseDate": "1997-12-19",              // or "year": 1997
      "genre": "Drama,Romance",                 // string or array
      "cover": { "url": "https://…" },
      "imdbRatingValue": 7.9, "detailPath": "titanic-abc"
    }
  ]
}
```

### Detail (movie / series)

Anything the API returns is accepted; these keys are used when present:
`title, year/releaseDate, imdbRatingValue/rating, genre/genres,
description/overview, cover/posterUrl, language/countryName,
duration/runtime, seasons[] {number|seasonNumber, episodeCount|episodes[]},
episodes[] {season, episode, title, description}`.

### Playback

```jsonc
{
  "hasResource": true, "limited": false, "limitedCode": null,
  "downloads": [
    { "url": "https://cdn…/titanic-1080.mp4", "resolution": 1080, "size": 2147483648 }
  ],
  "captions": [
    { "lan": "en", "lanName": "English", "url": "https://cdn…/titanic.en.srt" }
  ]
}
```

`downloads` may also be a nested object `{downloads:[…], captions:[…]}` or
the files may sit directly under `files` / `subtitles`.

## Unavailable capabilities

If ZST does not expose something (e.g. dedicated seasons endpoint), the bot
says so honestly:

| Capability missing | Bot behavior |
| --- | --- |
| Search / trending / latest | “⚠️ Movie service is temporarily unavailable.” |
| Details for a title | same, per title |
| Seasons/episodes data | “⚠️ Season information is not available for this series.” |
| Playable URL | “⚠️ No playable source is currently available for this title.” |
| Qualities | only qualities actually returned are shown |
| Subtitles | only languages actually returned are shown (English preferred) |

## Temporary / signed URLs

ZST playback URLs are treated as temporary:

- Never cached (Redis or DB), never logged in full.
- Re-requested at each Watch step and at worker execution time.
- The queue captures them only as a fallback for the few seconds between
  enqueue and worker pickup; the worker always re-resolves fresh first.
