import type { ErrorReason, MissingReason, Movie, MovieView, Source, SourceState } from '../model.ts';

const SELECTORS = {
  row: '.movie',
  imdbLink: 'a[href*="imdb.com/title/"]',
  rowTitle: 'a[id^="movie-"]',
  pageTitle: 'h1 > a[href*="imdb.com/title/"]',
} as const;

const IMDB_ID_IN_TITLE_URL = /\/title\/(tt\d+)/i;
// "[0]" … "[3]"
const SCORE_IN_ICON_ALT = /\[(\d)\]/;

const LABELS: Record<Source, string> = { kinopoisk: 'KP', imdb: 'IMDb' };
const SOURCE_NAMES: Record<Source, string> = { kinopoisk: 'Kinopoisk', imdb: 'IMDb' };

const REASON_TEXTS: Record<MissingReason | ErrorReason, (sourceName: string) => string> = {
  'no-rating': (sourceName) => `This title has no ${sourceName} rating yet`,
  'no-verified-match': (sourceName) => `No verified ${sourceName} match was found`,
  'source-unreachable': (sourceName) => `Could not reach ${sourceName}`,
  'title-error': (sourceName) => `${sourceName} returned an error for this title`,
  'search-metadata-missing': (sourceName) => `IMDb returned no metadata to search ${sourceName} with`,
  'search-metadata-unreachable': (sourceName) => `Could not load IMDb metadata to search ${sourceName}`,
  'search-unavailable': (sourceName) => `${sourceName} search is unavailable`,
  'wikidata-unreachable': () => 'Could not reach Wikidata',
  unexpected: () => 'Unexpected error',
};

export const describeReason = (source: Source, reason: MissingReason | ErrorReason) => (
  REASON_TEXTS[reason](SOURCE_NAMES[source])
);

const RATING_TIERS = [
  { minimum: 8, name: 'excellent' },
  { minimum: 7, name: 'good' },
  { minimum: 6, name: 'average' },
  { minimum: 5, name: 'weak' },
] as const;

const ratingFormat = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const votesFormat = new Intl.NumberFormat('en-US');

export const ratingTier = (rating: number) => (
  RATING_TIERS.find(({ minimum }) => rating >= minimum)?.name ?? 'bad'
);

export const extractImdbId = (href: string | null | undefined) => (
  href?.match(IMDB_ID_IN_TITLE_URL)?.[1] ?? null
);

const bechdelScore = (row: Element) => {
  const iconAlt = row.querySelector(`${SELECTORS.imdbLink} img`)?.getAttribute('alt');
  const score = iconAlt?.match(SCORE_IN_ICON_ALT)?.[1];
  return score === undefined ? null : Number(score);
};

const createBadge = (source: Source) => {
  const badge = document.createElement('a');
  badge.className = 'bte-badge';
  badge.dataset.source = source;
  return badge;
};

const mountView = (title: HTMLElement, row: HTMLElement | null): MovieView => {
  const badges = { kinopoisk: createBadge('kinopoisk'), imdb: createBadge('imdb') };
  const ratings = document.createElement('span');
  ratings.className = 'bte-ratings';
  ratings.append(badges.imdb, badges.kinopoisk);
  const genres = document.createElement('span');
  genres.className = 'bte-genres';
  title.before(ratings);
  // List rows become a grid of fixed columns that the filter bar lines up with.
  row?.classList.add('bte-row');
  title.after(genres);
  return { row, title, badges, genres };
};

const badgeContent = (source: Source, state: SourceState) => {
  const label = LABELS[source];
  switch (state.status) {
    case 'loading':
      return { text: '', title: `Loading ${label} rating`, href: null };
    case 'ready': {
      const rating = ratingFormat.format(state.rating);
      const votes = state.votes ? `\nVotes: ${votesFormat.format(state.votes)}` : '';
      return { text: rating, title: `${label} rating: ${rating}${votes}`, href: state.href };
    }
    case 'missing':
      return { text: '—', title: `${label}: ${describeReason(source, state.reason)}`, href: state.href };
    case 'error':
      return { text: '', title: `${label}: ${describeReason(source, state.reason)}`, href: null };
  }
};

const renderBadge = (badge: HTMLAnchorElement, source: Source, state: SourceState) => {
  const { text, title, href } = badgeContent(source, state);
  badge.dataset.state = state.status;
  if (state.status === 'ready') badge.dataset.tier = ratingTier(state.rating);
  else delete badge.dataset.tier;
  badge.textContent = text;
  badge.title = title;
  badge.ariaLabel = title.split('\n')[0] ?? title;
  if (href) {
    badge.href = href;
    badge.target = '_blank';
    badge.rel = 'noopener noreferrer';
  } else {
    badge.removeAttribute('href');
  }
};

export const renderMovie = (movie: Movie) => {
  for (const view of movie.views) {
    renderBadge(view.badges.kinopoisk, 'kinopoisk', movie.kinopoisk);
    renderBadge(view.badges.imdb, 'imdb', movie.imdb);
    view.genres.textContent = movie.genres?.join(' · ') ?? '';
    view.genres.title = view.genres.textContent;
    view.genres.hidden = !movie.genres?.length;
  }
};

// Some lists repeat a movie, so it can have several views.
export const mountBadges = (root: ParentNode) => {
  const movies = new Map<string, Movie>();
  const addView = (imdbId: string, view: MovieView, bechdel: number | null) => {
    const movie = movies.get(imdbId) ?? {
      imdbId,
      bechdel,
      imdb: { status: 'loading' },
      kinopoisk: { status: 'loading' },
      genres: null,
      views: [],
    };
    movie.views.push(view);
    movies.set(imdbId, movie);
  };

  root.querySelectorAll<HTMLElement>(SELECTORS.row).forEach((row) => {
    const imdbId = extractImdbId(row.querySelector(SELECTORS.imdbLink)?.getAttribute('href'));
    const title = row.querySelector<HTMLElement>(SELECTORS.rowTitle);
    if (imdbId && title) addView(imdbId, mountView(title, row), bechdelScore(row));
  });
  root.querySelectorAll<HTMLElement>(SELECTORS.pageTitle).forEach((link) => {
    const imdbId = extractImdbId(link.getAttribute('href'));
    if (imdbId) addView(imdbId, mountView(link, null), null);
  });

  movies.forEach(renderMovie);
  return movies;
};
