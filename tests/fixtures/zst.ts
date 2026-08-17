/**
 * ZST response fixtures — mirror the publicly documented Moviebox API
 * family shapes used by the adapter schemas.
 */

export const movieItemRaw = {
  subjectId: "206379412718240440",
  subjectType: 1,
  title: "Titanic",
  description: "A seventeen-year-old aristocrat falls in love…",
  releaseDate: "1997-12-19",
  duration: 11700,
  genre: "Drama,Romance",
  cover: { url: "https://cdn.example.test/posters/titanic.jpg", thumbnail: "https://cdn.example.test/posters/titanic-t.jpg" },
  countryName: "United States",
  imdbRatingValue: 7.9,
  detailPath: "titanic-kGoZgiDdff",
  subtitles: "en,fr,es",
  hasResource: true,
};

export const seriesItemRaw = {
  subjectId: "551234567890123456",
  subjectType: 2,
  title: "Merlin",
  description: "The adventures of the young warlock Merlin.",
  releaseDate: "2008-09-20",
  duration: 2700,
  genre: "Drama,Fantasy",
  cover: { url: "https://cdn.example.test/posters/merlin.jpg" },
  countryName: "United Kingdom",
  imdbRatingValue: 7.9,
  detailPath: "merlin-kXxXxXxXxX",
  subtitles: "en",
  hasResource: true,
};

export const searchResponse = {
  pager: { page: 1, perPage: 10, totalCount: 2, hasMore: false, nextPage: null },
  items: [movieItemRaw, seriesItemRaw],
};

export const searchResponseEnveloped = { data: searchResponse, code: 0 };

export const trendingResponse = {
  pager: { page: 1 },
  subjectList: [movieItemRaw, seriesItemRaw],
};

export const seriesDetailRaw = {
  subjectId: "551234567890123456",
  subjectType: 2,
  title: "Merlin",
  description: "The adventures of the young warlock Merlin.",
  imdbRatingValue: 7.9,
  genre: "Drama,Fantasy",
  seasons: [
    {
      seasonNumber: 1,
      episodeCount: 3,
      episodes: [
        { episode: 1, title: "The Dragon's Call", description: "Young Merlin arrives in Camelot." },
        { episode: 2, title: "Valiant", description: "A knight uses a magical shield." },
        { episode: 3, title: "The Mark of Nimueh", description: "A plague spreads." },
      ],
    },
    {
      seasonNumber: 2,
      episodeCount: 2,
      episodes: [
        { episode: 1, title: "The Curse of Cornelius Sigan", description: "A tomb is opened." },
        { episode: 2, title: "The Once and Future Queen", description: "A tournament." },
      ],
    },
  ],
};

export const movieDetailRaw = {
  subjectId: "206379412718240440",
  title: "Titanic",
  description: "A seventeen-year-old aristocrat falls in love…",
  releaseDate: "1997-12-19",
  duration: 11700,
  genre: "Drama,Romance",
  imdbRatingValue: 7.9,
  countryName: "United States",
};

export const playbackRaw = {
  hasResource: true,
  limited: false,
  limitedCode: null,
  downloads: [
    { id: "f1", url: "https://cdn.example.test/media/titanic-1080.mp4", resolution: 1080, size: 2147483648 },
    { id: "f2", url: "https://cdn.example.test/media/titanic-720.mp4", resolution: 720, size: 1073741824 },
    { id: "f3", url: "https://cdn.example.test/media/titanic-480.mp4", resolution: 480, size: 536870912 },
  ],
  captions: [
    { id: "c1", lan: "en", lanName: "English", url: "https://cdn.example.test/sub/titanic.en.srt", delay: 0 },
    { id: "c2", lan: "fr", lanName: "French", url: "https://cdn.example.test/sub/titanic.fr.srt", delay: 0 },
  ],
};

export const playbackRawEnveloped = { data: playbackRaw };

/** A broken payload (missing ids) — must be rejected by the mapper. */
export const brokenItemRaw = { subjectType: 1, title: "No id here" };
