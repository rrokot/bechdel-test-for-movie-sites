import type { ImdbPreview } from '../../sources/imdb.ts';
import type { Movie } from '../model.ts';
import { createElement } from './dom.ts';

type LoadPreview = (imdbId: string) => Promise<ImdbPreview | null>;

// Long enough not to load every title the pointer passes on its way.
export const HOVER_DELAY_MS = 250;

const PREVIEWED_TITLE_CLASS = 'bte-previewed';

export const formatRuntime = (totalMinutes: number) => {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return [hours && `${hours} h`, minutes && `${minutes} min`].filter(Boolean).join(' ');
};

const createPoster = (posterUrl: string | null) => (
  createElement('div', { className: 'bte-preview-poster' }, posterUrl
    ? [createElement('img', { alt: '', referrerPolicy: 'no-referrer', src: posterUrl })]
    : [])
);

const createLabeledText = (label: string, text: string) => (text
  ? [createElement('p', {}, [createElement('span', { className: 'bte-preview-label', textContent: label }), text])]
  : []);

const createCredits = ({ directors, stars }: ImdbPreview) => [
  ...createLabeledText(directors.length > 1 ? 'Directors' : 'Director', directors.join(', ')),
  ...createLabeledText('Stars', stars.join(', ')),
];

const createContent = ({ posterUrl }: ImdbPreview, paragraphs: HTMLElement[]) => [
  createPoster(posterUrl),
  createElement('div', { className: 'bte-preview-details' }, paragraphs),
];

const createCardContent = (preview: ImdbPreview) => {
  const { title, year, runtimeMinutes } = preview;
  const yearAndRuntime = [year, runtimeMinutes && formatRuntime(runtimeMinutes)].filter(Boolean).join(' · ');
  return createContent(preview, [
    createElement('p', { className: 'bte-preview-title', textContent: title }),
    ...(yearAndRuntime ? [createElement('p', { className: 'bte-preview-facts', textContent: yearAndRuntime })] : []),
    ...createCredits(preview),
  ]);
};

// The page's own heading already shows the title and the year.
const createPageContent = (preview: ImdbPreview) => createContent(preview, [
  ...createLabeledText('Running time', preview.runtimeMinutes ? formatRuntime(preview.runtimeMinutes) : ''),
  ...createCredits(preview),
]);

const warnPreviewFailed = (error: unknown) => console.warn('[Bechdel ratings]', error);

// One card serves the whole list: it opens next to the title that is hovered
// or focused from the keyboard.
export const mountListPreview = (movies: Iterable<Movie>, loadPreview: LoadPreview) => {
  // An "auto" popover also closes on Escape and on a click.
  const card = createElement('div', { className: 'bte-preview', role: 'tooltip', popover: 'auto' });
  document.body.append(card);

  let activeTitle: Element | null = null;
  let openTimer: ReturnType<typeof setTimeout> | undefined;

  const close = () => {
    clearTimeout(openTimer);
    activeTitle?.classList.remove(PREVIEWED_TITLE_CLASS);
    activeTitle = null;
    card.hidePopover();
  };

  const open = async (title: Element, imdbId: string) => {
    try {
      const preview = await loadPreview(imdbId);
      if (!preview || activeTitle !== title) return;
      card.replaceChildren(...createCardContent(preview));
      title.classList.add(PREVIEWED_TITLE_CLASS);
      card.showPopover();
    } catch (error) {
      warnPreviewFailed(error);
    }
  };

  const scheduleOpen = (title: Element, imdbId: string) => {
    close();
    activeTitle = title;
    openTimer = setTimeout(() => void open(title, imdbId), HOVER_DELAY_MS);
  };

  for (const { imdbId, views } of movies) {
    for (const { row, title } of views) {
      if (!row) continue;
      title.addEventListener('pointerenter', ({ pointerType }) => {
        if (pointerType !== 'touch') scheduleOpen(title, imdbId);
      });
      title.addEventListener('pointerleave', close);
      title.addEventListener('focus', () => {
        if (title.matches(':focus-visible')) scheduleOpen(title, imdbId);
      });
      title.addEventListener('blur', close);
    }
  }
};

const fillPagePreview = async (section: HTMLElement, imdbId: string, loadPreview: LoadPreview) => {
  try {
    const preview = await loadPreview(imdbId);
    if (!preview) {
      section.remove();
      return;
    }
    section.replaceChildren(...createPageContent(preview));
    section.ariaBusy = null;
  } catch (error) {
    section.remove();
    warnPreviewFailed(error);
  }
};

// A movie's own page has room to show the preview without hovering: below the
// test result, above the reviews.
export const mountPagePreview = async (movies: Iterable<Movie>, loadPreview: LoadPreview) => {
  for (const { imdbId, views } of movies) {
    const heading = views.find(({ row }) => !row)?.title.closest('h1');
    if (!heading) continue;
    const section = createElement('div', { className: 'bte-page-preview', ariaBusy: 'true' });
    const reviewsHeading = heading.parentElement?.querySelector(':scope > h2');
    if (reviewsHeading) reviewsHeading.before(section);
    else heading.after(section);
    await fillPagePreview(section, imdbId, loadPreview);
  }
};
