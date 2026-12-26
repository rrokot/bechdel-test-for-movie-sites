import { fetchImdbPreview, type ImdbPreview } from '../../sources/imdb.ts';

const previewsByImdbId = new Map<string, Promise<ImdbPreview | null>>();

export const loadPreview = (imdbId: string) => {
  const requested = previewsByImdbId.get(imdbId);
  if (requested) return requested;
  const preview = fetchImdbPreview(imdbId);
  previewsByImdbId.set(imdbId, preview);
  // Forget a failure, so that the next hover tries again.
  preview.catch(() => previewsByImdbId.delete(imdbId));
  return preview;
};
