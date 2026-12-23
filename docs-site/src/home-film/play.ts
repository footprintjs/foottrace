/** Plays the film of the home page: its clock, its words and its buttons. What is drawn is in scene/. */
import { BEATS, T } from './script.ts';
import type { Tale } from './tale.ts';
import { css, worldAt } from './worlds.ts';

export interface Film {
  /** `words` is where the words end that stand above the picture, in pixels. It is 0 when they stand beside it. */
  resize(width: number, height: number, density: number, words: number): void;
  /** `t` is the film's time; `clock` goes on when the film has ended. */
  draw(t: number, clock: number): void;
}

export function play(root: HTMLElement, tale: Tale, open: (canvas: HTMLCanvasElement, tale: Tale) => Film) {
  const canvas = root.querySelector('canvas')!;
  const button = root.querySelector<HTMLButtonElement>('[data-play]')!;
  const cards = [...root.querySelectorAll<HTMLElement>('[data-card]')];
  const stops = [...root.querySelectorAll<HTMLButtonElement>('[data-stop]')];
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let film: Film;
  try {
    film = open(canvas, tale);
  } catch {
    root.classList.remove('is-live'); // no 3D here: the words alone
    return;
  }

  // when less motion is asked for, it opens on a still and each stop is one
  let [t, clock, before, frame, seen, playing, now] = [calm.matches ? BEATS[0]!.still : 0, 0, 0, 0, true, !calm.matches, -2];
  const say = () => {
    const ended = t >= T.end;
    button.dataset['state'] = playing && !ended ? 'playing' : 'paused';
    button.setAttribute('aria-label', playing && !ended ? 'Pause the film' : ended ? 'Watch the film again' : 'Play the film');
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
    frame = seen ? requestAnimationFrame(tick) : 0;
    const passed = Math.min(0.05, (at - before) / 1000 || 0);
    before = at;
    if (!calm.matches) clock += passed;
    if (playing && t < T.end) {
      t = Math.min(T.end, t + passed);
      if (t === T.end) say();
    }
    draw();
  };
  const go = (to: number, on = playing) => {
    [t, playing] = [to, on];
    say();
    draw();
  };

  const sizes = new ResizeObserver(() => {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    const above = Number(getComputedStyle(root).getPropertyValue('--above')); // the style sheet says where the words stand, and the eye follows
    film.resize(width, height, Math.min(devicePixelRatio, 2), above ? Math.max(...cards.map((card) => card.offsetTop + card.offsetHeight)) : 0);
    draw();
  });
  for (const one of [canvas, ...cards]) sizes.observe(one); // the words can change place when the canvas keeps its size
  // its last strip under the header of the site is not worth a 3D picture while the pictures below it play
  new IntersectionObserver((entries) => {
    seen = entries.at(-1)!.isIntersecting;
    if (seen && !frame) frame = requestAnimationFrame(tick);
  }, { rootMargin: '-90px 0px 0px' }).observe(root);
  button.addEventListener('click', () => (t >= T.end ? go(0, true) : go(t, !playing)));
  stops.forEach((stop, i) => stop.addEventListener('click', () => go(calm.matches ? BEATS[i]!.still : BEATS[i]!.from)));
  // a link that has the focus must not leave while it is about to be pressed
  root.querySelector('.film-cards')!.addEventListener('focusin', () => go(t, false));
  calm.addEventListener('change', () => { if (calm.matches) go(t, false); });
  root.addEventListener('film:to', (event) => go((event as CustomEvent<number>).detail, false));
  say();
  root.dataset['ready'] = '';
}
