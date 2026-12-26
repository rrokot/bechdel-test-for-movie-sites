import { fetchImdbPreview, type ImdbPreview } from '../../sources/imdb.ts';

const previews = new Map<string, Promise<ImdbPreview | null>>();

// Asks IMDb once per title and page visit; a failed request is retried on the
// next hover.
export const loadPreview = (imdbId: string) => {
  const known = previews.get(imdbId);
  if (known) return known;
  const preview = fetchImdbPreview(imdbId);
  previews.set(imdbId, preview);
  preview.catch(() => previews.delete(imdbId));
  return preview;
};
