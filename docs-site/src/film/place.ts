/**
 * A reader who turns the phone stays at the line they were reading. The page gets another length then, and a browser
 * may only keep the distance to its top. A story in 3D that is as long as 15 windows makes the difference very large:
 * the reader would land in another part of the page. The front page of the family has the same file.
 */

/**
 * `bar` stays at the top of the window, and people read below it. `lines` is all that can be read, in the order of the
 * page. `stage` stands still in the window while its story goes by. It says null when no story is told like that.
 */
export function keepPlace(bar: Element, lines: Iterable<Element>, stage: () => HTMLElement | null): void {
  /** As high as the window while a phone shows its address bar. Who only hides the bar does not turn the phone. */
  const pane = document.body.appendChild(document.createElement('i'));
  pane.style.cssText = 'position: absolute; top: 0; height: 100vh; height: 100svh; visibility: hidden';
  const size = () => `${document.documentElement.clientWidth} ${pane.offsetHeight}`;
  /** Where the page can be read from, in pixels from the top of the window. */
  const edge = () => Math.max(0, bar.getBoundingClientRect().bottom);
  /** How far the page goes until a line is over, in pixels. A story is over when its end and the end of its stage meet. */
  const way = (line: Element, height: number) => {
    const still = stage();
    // right after a turn the stage may still leave room for the bar as it was. Where it ends in the window does not depend on that
    return still?.parentElement === line ? height - (parseFloat(getComputedStyle(still).top) + still.offsetHeight - edge()) : height;
  };
  /** The first line that can be seen: which part of its way it has gone, or how many pixels it is below the edge. */
  let place: { readonly line: Element; readonly gone: number; readonly below: number } | undefined;
  /** Where the page has gone by itself. Until the reader scrolls, the place stays the same: who turns back is where they were. */
  let went: number | undefined;
  const take = () => {
    const [at, story] = [edge(), stage()?.parentElement];
    place = went = undefined;
    if (scrollY < 1) return; // the top of the page stays the top
    for (const line of lines) {
      const { top, bottom, height } = line.getBoundingClientRect();
      if (bottom <= at) continue; // it is over, or hidden: then its end is at 0
      if (place && !place.line.contains(line)) return; // of two lines inside each other it is the inner one
      place = { line, gone: Math.max(0, at - top) / way(line, height), below: Math.max(0, top - at) };
      if (line === story) return; // its words stand still while it goes by
    }
  };
  const back = () => {
    if (!place) return;
    const { top, height } = place.line.getBoundingClientRect();
    scrollBy({ top: top + way(place.line, height) * place.gone - place.below - edge(), behavior: 'instant' });
    went = scrollY;
  };
  let before = size();
  const follow = () => {
    const now = size();
    if (now !== before) back();
    else if (went === undefined || Math.abs(scrollY - went) > 1) take();
    before = now;
  };
  addEventListener('scroll', follow, { passive: true });
  addEventListener('resize', follow);
  follow(); // a browser may have put the reader here, after a reload or on the way back
}
