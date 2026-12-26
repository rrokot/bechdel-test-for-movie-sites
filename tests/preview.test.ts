import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { collectMovies } from '../src/bechdeltest/ui/badges.ts';
import { formatRuntime, HOVER_DELAY_MS, mountListPreview, mountPagePreview } from '../src/bechdeltest/ui/preview.ts';
import type { ImdbPreview } from '../src/sources/imdb.ts';
import { fixture } from './helpers.ts';

const bluff: ImdbPreview = {
  title: 'The Bluff',
  year: 2025,
  runtimeMinutes: 103,
  posterUrl: 'https://m.media-amazon.com/images/M/bluff.jpg',
  directors: ['Frank E. Flowers'],
  stars: ['Priyanka Chopra Jonas', 'Karl Urban'],
};

const pointer = (type: string, pointerType = 'mouse') => new PointerEvent(type, { pointerType });
const titleLink = (id: string) => document.querySelector<HTMLElement>(id)!;
const openCard = () => document.querySelector<HTMLElement>('.bte-preview[data-open]');
const waitForHoverDelay = () => vi.advanceTimersByTimeAsync(HOVER_DELAY_MS);

describe('mountListPreview', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // happy-dom has no popovers.
    Object.assign(HTMLElement.prototype, {
      showPopover(this: HTMLElement) { this.dataset.open = ''; },
      hidePopover(this: HTMLElement) { delete this.dataset.open; },
    });
    document.body.innerHTML = fixture('bechdeltest-list.html');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens for a hovered title and closes when the pointer leaves', async () => {
    const loadPreview = vi.fn(async () => bluff);
    mountListPreview(collectMovies(document).values(), loadPreview);
    const title = titleLink('#movie-12333');

    title.dispatchEvent(pointer('pointerenter'));
    expect(loadPreview).not.toHaveBeenCalled();
    await waitForHoverDelay();

    expect(loadPreview).toHaveBeenCalledWith('tt14181714');
    expect(openCard()?.querySelector('img')?.getAttribute('src')).toBe(bluff.posterUrl);
    expect([...openCard()!.querySelectorAll('p')].map(({ textContent }) => textContent)).toEqual([
      'The Bluff', '2025 · 1 h 43 min', 'DirectorFrank E. Flowers', 'StarsPriyanka Chopra Jonas, Karl Urban',
    ]);
    expect(title.classList.contains('bte-previewed')).toBe(true);

    title.dispatchEvent(pointer('pointerleave'));
    expect(openCard()).toBeNull();
    expect(title.classList.contains('bte-previewed')).toBe(false);
  });

  it('ignores touches and titles the pointer only passes', async () => {
    const loadPreview = vi.fn(async () => bluff);
    mountListPreview(collectMovies(document).values(), loadPreview);
    const title = titleLink('#movie-12333');

    title.dispatchEvent(pointer('pointerenter', 'touch'));
    await waitForHoverDelay();
    title.dispatchEvent(pointer('pointerenter'));
    title.dispatchEvent(pointer('pointerleave'));
    await waitForHoverDelay();

    expect(loadPreview).not.toHaveBeenCalled();
  });

  it('does not open for a title the pointer left while it was loading', async () => {
    const slow = Promise.withResolvers<ImdbPreview>();
    mountListPreview(collectMovies(document).values(), () => slow.promise);
    const title = titleLink('#movie-12333');

    title.dispatchEvent(pointer('pointerenter'));
    await waitForHoverDelay();
    title.dispatchEvent(pointer('pointerleave'));
    slow.resolve(bluff);
    await vi.runAllTimersAsync();

    expect(openCard()).toBeNull();
  });

  it('stays closed when the preview fails to load', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mountListPreview(collectMovies(document).values(), () => Promise.reject(new Error('offline')));

    titleLink('#movie-12333').dispatchEvent(pointer('pointerenter'));
    await waitForHoverDelay();

    expect(openCard()).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});

describe('mountPagePreview', () => {
  const pageWithReviews = () => {
    document.body.innerHTML = fixture('bechdeltest-view.html');
    document.querySelector('main')!.insertAdjacentHTML('beforeend', '<p>This movie passed 1 of 3 tests.</p><h2>Reviews</h2>');
    return collectMovies(document).values();
  };
  const section = () => document.querySelector<HTMLElement>('.bte-page-preview');

  it('reserves its place above the reviews and fills it in', async () => {
    const mounted = mountPagePreview(pageWithReviews(), async () => bluff);
    expect(section()?.ariaBusy).toBe('true');
    expect(section()?.nextElementSibling?.textContent).toBe('Reviews');
    await mounted;

    expect(section()?.ariaBusy).toBeNull();
    expect(section()?.querySelector('img')?.getAttribute('src')).toBe(bluff.posterUrl);
    expect([...section()!.querySelectorAll('p')].map(({ textContent }) => textContent)).toEqual([
      'Running time1 h 43 min', 'DirectorFrank E. Flowers', 'StarsPriyanka Chopra Jonas, Karl Urban',
    ]);
  });

  it('leaves nothing behind when there is no preview or it fails to load', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await mountPagePreview(pageWithReviews(), async () => null);
    expect(section()).toBeNull();
    await mountPagePreview(pageWithReviews(), () => Promise.reject(new Error('offline')));
    expect(section()).toBeNull();
    warn.mockRestore();
  });

  it('does not appear on lists', async () => {
    document.body.innerHTML = fixture('bechdeltest-list.html');
    await mountPagePreview(collectMovies(document).values(), async () => bluff);
    expect(section()).toBeNull();
  });
});

describe('formatRuntime', () => {
  it('leaves out zero hours and minutes', () => {
    expect([48, 60, 142].map(formatRuntime)).toEqual(['48 min', '1 h', '2 h 22 min']);
  });
});
