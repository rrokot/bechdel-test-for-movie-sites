import { CONFIG, URLS } from '../../shared/config.ts';
import { request } from '../../shared/http.ts';
import type { ImdbMetadata } from '../imdb.ts';
import { matchesFilm, matchesTitleAndYear } from './match.ts';
import { filmIdFromUrl, parseFilmPage, parseSearchResults } from './parse.ts';

const KINOPOISK_HOST = new URL(URLS.kinopoiskSearch).hostname;
const CAPTCHA_PATH = '/showcaptcha';
const SAME_YEAR_ONLY = 0;

// Kinopoisk answers anything but text/html with a 404 page, and silently
// redirects blocked visitors to a captcha, which must not count as "no match".
const fetchPage = async (url: string | URL) => {
  const response = await request(url, { headers: { Accept: 'text/html' } });
  const { hostname, pathname } = new URL(response.url);
  if (hostname !== KINOPOISK_HOST) throw new Error('Kinopoisk redirected outside Kinopoisk');
  if (pathname.startsWith(CAPTCHA_PATH)) throw new Error('Kinopoisk asked for a captcha');
  return response;
};

const fetchFilmPage = async (kinopoiskId: string) => {
  const { text, url } = await fetchPage(`${URLS.kinopoiskFilm}/${kinopoiskId}/`);
  return parseFilmPage(text, url);
};

const findMatchingIds = async (movie: ImdbMetadata, query: string, yearTolerance: number) => {
  const searchUrl = new URL(URLS.kinopoiskSearch);
  searchUrl.searchParams.set('kp_query', query);
  const { text, url } = await fetchPage(searchUrl);

  // A unique hit redirects straight to the film page.
  if (filmIdFromUrl(url)) {
    const page = parseFilmPage(text, url);
    return page && matchesFilm(page, movie, yearTolerance) ? [page.kinopoiskId] : [];
  }

  const candidates = parseSearchResults(text)
    .filter((candidate) => matchesTitleAndYear(candidate, movie, yearTolerance))
    .slice(0, CONFIG.kinopoiskCandidateLimit);

  const matchingIds = new Set<string>();
  for (const { kinopoiskId } of candidates) {
    const page = await fetchFilmPage(kinopoiskId);
    if (page && matchesFilm(page, movie, yearTolerance)) matchingIds.add(kinopoiskId);
  }
  return [...matchingIds];
};

// Several matches are as good as none: there is no telling which one is right.
const onlyIdOrNull = (ids: string[]) => (ids.length === 1 ? ids[0]! : null);

export const searchKinopoiskId = async (movie: ImdbMetadata) => {
  const title = movie.originalTitle || movie.title;
  if (!title || movie.year === null || !movie.directors.length) return null;

  const sameYearIds = await findMatchingIds(movie, `${title} ${movie.year}`, SAME_YEAR_ONLY);
  if (sameYearIds.length) return onlyIdOrNull(sameYearIds);

  return onlyIdOrNull(await findMatchingIds(movie, title, CONFIG.kinopoiskYearTolerance));
};
