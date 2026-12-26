import type { BechdelMovie } from '../shared/bechdel.ts';
import { CONFIG, URLS } from '../shared/config.ts';
import { request } from '../shared/http.ts';
import type { BechdelStatus } from '../shared/messages.ts';
import { runPool } from '../shared/pool.ts';
import { parseListPage, parseSitemap } from '../sources/bechdeltest.ts';

// A local copy of the whole bechdeltest.com movie list (about 11,000 movies,
// 1.3 MB). bechdeltest.com has no API, but its sitemap dates every list page,
// so a sync only downloads — and only rewrites — the pages that changed.
//
// Storage layout, versioned like the caches so a format change never needs a
// migration: one small meta key plus one key per list page.
const ANY_VERSION_PREFIX = 'bechdel:';
const CURRENT_VERSION_PREFIX = `${ANY_VERSION_PREFIX}v1:`;
const META_KEY = `${CURRENT_VERSION_PREFIX}meta`;
const pageKey = (url: string) => `${CURRENT_VERSION_PREFIX}page:${url}`;

// Differs from every date in the sitemap, so the page counts as changed.
const RETRY_ON_NEXT_SYNC = '';

type Meta = {
  syncedAt: number | null;
  // List page URL → its sitemap date.
  pages: Record<string, string>;
};

type BechdelDb = {
  meta: Meta;
  moviesByPageUrl: Map<string, BechdelMovie[]>;
  moviesByImdbId: Map<string, BechdelMovie>;
};

// The daily alarm normally keeps the copy fresh; the margin leaves it room
// before a lookup triggers a sync of its own.
const OVERDUE_AFTER_MS = CONFIG.bechdelSyncIntervalMs * 1.5;

// Read from storage once per worker lifetime and replaced after every sync.
let loadedDb: Promise<BechdelDb> | null = null;
let syncInProgress: Promise<void> | null = null;

const buildDb = (meta: Meta, moviesByPageUrl: Map<string, BechdelMovie[]>): BechdelDb => ({
  meta,
  moviesByPageUrl,
  moviesByImdbId: new Map([...moviesByPageUrl.values()].flatMap((movies) => movies.map((movie) => [movie.imdbId, movie]))),
});

const readDbFromStorage = async () => {
  const meta = ((await chrome.storage.local.get(META_KEY))[META_KEY] as Meta | undefined)
    ?? { syncedAt: null, pages: {} };
  const urls = Object.keys(meta.pages);
  const stored = urls.length ? await chrome.storage.local.get(urls.map(pageKey)) : {};
  const moviesByPageUrl = new Map(urls.flatMap((url) => {
    const movies = stored[pageKey(url)] as BechdelMovie[] | undefined;
    return movies ? [[url, movies] as const] : [];
  }));
  return buildDb(meta, moviesByPageUrl);
};

const loadDb = () => {
  loadedDb ??= readDbFromStorage();
  return loadedDb;
};

const downloadChangedPages = async () => {
  const listPages = parseSitemap((await request(URLS.bechdeltestSitemap)).text);
  if (!listPages.length) throw new Error('The bechdeltest.com sitemap lists no movie pages');

  const previous = await loadDb();
  const moviesByPageUrl = new Map<string, BechdelMovie[]>();
  const changedEntries: Record<string, BechdelMovie[]> = {};
  const meta: Meta = { syncedAt: previous.meta.syncedAt, pages: {} };
  let failedPages = 0;

  await runPool(listPages, CONFIG.bechdelSyncConcurrency, async ({ url, lastmod }) => {
    const previousMovies = previous.moviesByPageUrl.get(url);
    if (previousMovies && previous.meta.pages[url] === lastmod) {
      moviesByPageUrl.set(url, previousMovies);
      meta.pages[url] = lastmod;
      return;
    }
    try {
      const movies = parseListPage((await request(url)).text);
      moviesByPageUrl.set(url, movies);
      changedEntries[pageKey(url)] = movies;
      meta.pages[url] = lastmod;
    } catch (error) {
      failedPages += 1;
      console.warn('[Bechdel] Could not sync', url, error);
      if (previousMovies) {
        moviesByPageUrl.set(url, previousMovies);
        meta.pages[url] = RETRY_ON_NEXT_SYNC;
      }
    }
  });

  if (!failedPages) meta.syncedAt = Date.now();
  const droppedKeys = [...previous.moviesByPageUrl.keys()].filter((url) => !moviesByPageUrl.has(url)).map(pageKey);
  await chrome.storage.local.set({ ...changedEntries, [META_KEY]: meta });
  if (droppedKeys.length) await chrome.storage.local.remove(droppedKeys);
  loadedDb = Promise.resolve(buildDb(meta, moviesByPageUrl));
};

export const syncBechdelDb = () => {
  syncInProgress ??= downloadChangedPages().finally(() => {
    syncInProgress = null;
  });
  return syncInProgress;
};

export const dropRetiredBechdelDb = async () => {
  const retiredKeys = (await chrome.storage.local.getKeys())
    .filter((key) => key.startsWith(ANY_VERSION_PREFIX) && !key.startsWith(CURRENT_VERSION_PREFIX));
  if (retiredKeys.length) await chrome.storage.local.remove(retiredKeys);
};

// The first lookup waits for a full download; later ones answer from the
// current copy and refresh it in the background when it is overdue.
const ensureFresh = async () => {
  const { meta, moviesByPageUrl } = await loadDb();
  if (!moviesByPageUrl.size) {
    await syncBechdelDb();
  } else if (meta.syncedAt === null || Date.now() - meta.syncedAt > OVERDUE_AFTER_MS) {
    syncBechdelDb().catch((error: unknown) => console.warn('[Bechdel] Sync failed', error));
  }
};

export const findBechdelMovie = async (imdbId: string) => {
  await ensureFresh();
  return (await loadDb()).moviesByImdbId.get(imdbId) ?? null;
};

export const bechdelStatus = async (): Promise<BechdelStatus> => {
  const { meta, moviesByImdbId } = await loadDb();
  return { movies: moviesByImdbId.size, syncedAt: meta.syncedAt, syncing: syncInProgress !== null };
};
