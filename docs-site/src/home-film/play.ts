/** Plays the film of the home page: its clock, its words and its buttons. What is drawn is in scene/. */
import { BEATS, T } from './script.ts';
import { clamp } from '../film/math.ts';
import type { Tale } from './tale.ts';
import { css, worldAt } from './worlds.ts';

export interface Film {
  /** `words` is where the words end that stand above the picture, in pixels. It is 0 when they stand beside it. */
  resize(width: number, height: number, density: number, words: number): void;
  /** `t` is the film's time; `clock` is for what moves by itself, and it stands still when the film does. */
  draw(t: number, clock: number): void;
}

export function play(root: HTMLElement, tale: Tale, open: (canvas: HTMLCanvasElement, tale: Tale) => Film) {
  const canvas = root.querySelector('canvas')!;
  const button = root.querySelector<HTMLButtonElement>('[data-play]')!;
  const cards = [...root.querySelectorAll<HTMLElement>('[data-card]')];
  const stops = [...root.querySelectorAll<HTMLButtonElement>('[data-stop]')];
  const wish = matchMedia('(prefers-reduced-motion: reduce)');
  let calm = wish.matches; // kept here: Chrome tells no change of a wish that is read again in every frame
  let film: Film;
  try {
    film = open(canvas, tale);
  } catch {
    root.classList.remove('is-live'); // no 3D here: the words alone
    return;
  }

  // when less motion is asked for, it opens on a still and each stop is one
  let [t, clock, before, frame, playing, now] = [calm ? BEATS[0]!.still : 0, 0, 0, 0, !calm, -2];
  let [there, low, whole, asked] = [true, true, true, false];
  const seen = () => there && (low || whole || asked);
  /** The button says what the film does, and not only what was asked of it. */
  const runs = () => playing && t < T.end && seen();
  let pace = playing ? 1 : 0; // of what moves by itself: it comes to rest softly
  let moved = false; // the pictures of the page wait for this, see ../shots/play.ts
  const say = () => {
    button.dataset['state'] = runs() ? 'playing' : 'paused';
    button.setAttribute('aria-label', runs() ? 'Pause the film' : t >= T.end ? 'Watch the film again' : 'Play the film');
  };
  const draw = () => {
    film.draw(t, clock);
    root.style.setProperty('--sky', css(worldAt(t).top));
    const beat = BEATS.findLastIndex(({ from }) => t >= from);
    stops.forEach((stop, i) => {
      const { from } = BEATS[i]!;
      const next = BEATS[i + 1]?.from ?? T.end;
      stop.style.setProperty('--done', String(Math.min(1, Math.max(0, (t - from) / (next - from)))));
    });
    const shown = t <= BEATS[beat]!.to ? beat : -1;
    if (shown === now) return;
    now = shown;
    cards.forEach((card, i) => card.classList.toggle('on', i === shown));
    stops.forEach((stop, i) => (i === beat ? stop.setAttribute('aria-current', 'step') : stop.removeAttribute('aria-current')));
  };
  const tick = (at: number) => {
    const passed = Math.min(0.05, (at - before) / 1000 || 0);
    before = at;
    const moves = playing && t < T.end;
    pace = calm ? 0 : clamp(pace + (moves ? passed : -passed) / 0.8);
    clock += passed * pace;
    if (moves) {
      t = Math.min(T.end, t + passed);
      if (t === T.end) say();
    }
    draw();
    // when nothing moves, nothing is drawn
    frame = seen() && (moves || pace > 0) ? requestAnimationFrame(tick) : 0;
    if (root.toggleAttribute('data-moves', frame > 0) !== moved) root.dispatchEvent(new Event('film:turn', { bubbles: true }));
    moved = frame > 0;
  };
  const wake = () => { if (seen() && !frame) frame = requestAnimationFrame(tick); };
  const go = (to: number, on = playing) => {
    [t, playing] = [to, on];
    say();
    draw();
    wake();
  };

  const sizes = new ResizeObserver(() => {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    const above = Number(getComputedStyle(root).getPropertyValue('--above')); // the style sheet says where the words stand, and the eye follows
    film.resize(width, height, Math.min(devicePixelRatio, 2), above ? Math.max(...cards.map((card) => card.offsetTop + card.offsetHeight)) : 0);
    draw();
  });
  for (const one of [canvas, ...cards]) sizes.observe(one); // the words can change place when the canvas keeps its size
  const watch = (margin: string, part: number, tell: (is: boolean) => void) => new IntersectionObserver((entries) => {
    const { isIntersecting, intersectionRatio } = entries.at(-1)!;
    tell(isIntersecting && intersectionRatio >= part);
    say();
    wake();
  }, { rootMargin: margin, threshold: part }).observe(root);
  watch('-90px 0px 0px', 0, (is) => { [there, asked] = [is, is && asked]; }); // under the header of the site nobody sees it
  // when it has left the lower half of the window, it is the turn of the pictures below it, unless somebody asks for it
  watch('-45% 0px 0px', 0, (is) => { [low, asked] = [is, false]; });
  // in a very high window it never reaches the lower half, but there it can be seen whole
  watch('0px', 0.98, (is) => { whole = is; });
  document.fonts.addEventListener('loadingdone', wake); // the signs are written again
  canvas.addEventListener('webglcontextrestored', wake); // the browser had thrown the picture away, so a film at rest is drawn again
  button.addEventListener('click', () => {
    const on = !runs();
    asked = true;
    go(t >= T.end ? 0 : t, on);
  });
  stops.forEach((stop, i) => stop.addEventListener('click', () => {
    asked = true;
    go(calm ? BEATS[i]!.still : BEATS[i]!.from);
  }));
  // a link that has the focus must not leave while it is about to be pressed
  root.querySelector('.film-cards')!.addEventListener('focusin', () => go(t, false));
  wish.addEventListener('change', () => {
    calm = wish.matches;
    if (calm) go(t, false);
  });
  // for tools that look at one moment of it
  root.addEventListener('film:to', (event) => go((event as CustomEvent<number>).detail, false));
  say();
  root.dataset['ready'] = '';
}
