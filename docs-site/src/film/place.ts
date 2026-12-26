/**
 * A reader who turns the phone stays at the line they were reading. The page gets another length then, and a browser
 * may only keep the distance to its top. A story that is as long as 15 windows makes the difference very large: the
 * reader would land in another part of the page. The front page of the family has the same file.
 */

/** The place is taken when nobody has scrolled for so long, in ms. */
const RESTS = 150;
/** What is higher than so many windows is a story: it stands still in the window while it goes by, and is over when its end comes into the window. */
const LONG = 4;

/**
 * `bar` stays at the top of the window, and people read below it. `story` is as long as many windows, so the height of
 * the window changes it too. `lines` is all that can be read after it, in the order of the page.
 */
export function keepPlace(bar: Element, story: HTMLElement | null, lines: readonly Element[]): void {
  const page = document.documentElement;
  const all = story ? [story, ...lines] : lines;
  /** Another one when the page is laid out again. A phone that hides its address bar changes only `innerHeight`. */
  const layout = () => `${page.clientWidth} ${story?.offsetHeight}`;
  /** Where the page can be read from, in pixels from the top of the window. */
  const edge = () => Math.max(0, bar.getBoundingClientRect().bottom);
  /** How far the page goes until a line is over, in pixels. */
  const way = (height: number, at: number) => (height > LONG * innerHeight ? height - innerHeight + at : height);
  /** The first line that can be seen: which part of its way it has gone, or how many pixels it is below the edge. */
  let place: { readonly line: Element; readonly gone: number; readonly below: number; laid: string } | undefined;
  const take = () => {
    const [at, laid] = [edge(), layout()];
    place = undefined;
    for (const line of all) {
      const { top, bottom, height } = line.getBoundingClientRect();
      // of two lines inside each other it is the inner one. What is hidden has its end at 0
      if (bottom <= at || (place && !place.line.contains(line))) continue;
      place = { line, gone: Math.max(0, at - top) / way(height, at), below: Math.max(0, top - at), laid };
    }
  };
  let rests: ReturnType<typeof setTimeout> | undefined;
  addEventListener('scroll', () => { clearTimeout(rests); rests = setTimeout(take, RESTS); }, { passive: true });
  addEventListener('resize', () => {
    const laid = layout();
    if (!place || place.laid === laid) return;
    place.laid = laid;
    const at = edge();
    const { top, height } = place.line.getBoundingClientRect();
    scrollBy({ top: top + way(height, at) * place.gone - place.below - at, behavior: 'instant' });
  });
}
