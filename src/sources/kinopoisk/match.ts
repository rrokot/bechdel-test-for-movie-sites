import type { ImdbMetadata } from '../imdb.ts';
import type { Candidate, FilmPage } from './parse.ts';

const DIACRITICS = /\p{Mark}/gu;
const PUNCTUATION_AND_SPACES = /[^\p{Letter}\p{Number}]+/gu;

export const normalizeForComparison = (text: string) => (
  text
    .normalize('NFKD')
    .replace(DIACRITICS, '')
    .toLocaleLowerCase('en-US')
    .replace(PUNCTUATION_AND_SPACES, ' ')
    .trim()
);

const normalizedSet = (names: readonly string[]) => (
  new Set(names.map(normalizeForComparison).filter(Boolean))
);

export const matchesTitleAndYear = (
  candidate: Candidate,
  movie: ImdbMetadata,
  yearTolerance: number,
) => {
  if (candidate.year === null || movie.year === null) return false;
  if (Math.abs(candidate.year - movie.year) > yearTolerance) return false;
  const movieTitles = normalizedSet([movie.originalTitle, movie.title]);
  return candidate.titles.some((title) => movieTitles.has(normalizeForComparison(title)));
};

// A search hit is only trusted when title, year and director all agree.
export const matchesFilm = (page: FilmPage, movie: ImdbMetadata, yearTolerance: number) => {
  if (!matchesTitleAndYear(page, movie, yearTolerance)) return false;
  const movieDirectors = normalizedSet(movie.directors);
  return page.directors.some((director) => movieDirectors.has(normalizeForComparison(director)));
};
