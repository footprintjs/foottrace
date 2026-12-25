/** Plays the film of the home page, and gives its time to whoever takes the slider. What is drawn is in scene/. */
import { clamp, ease, lerp } from '../film/math.ts';
import { css } from '../home-film/worlds.ts';
import type { Tale } from './moments.ts';
import { at, held } from './plan.ts';
import type { Picture } from './scene/scene.ts';
import { BEATS, NOW, T } from './script.ts';
import { worldOf } from './worlds.ts';

/** The still that is shown when less motion is asked for: all of the night is there. */
const STILL = T.pulls - 0.1;

export function play(root: HTMLElement, tale: Tale, open: (canvas: HTMLCanvasElement, tale: Tale) => Picture) {
  const one = <E extends HTMLElement>(name: string) => root.querySelector<E>(name)!;
  const [canvas, button, line, slider] = [one<HTMLCanvasElement>('canvas'), one<HTMLButtonElement>('[data-play]'), one('[data-line]'), one<HTMLInputElement>('[data-line] input')];
  const cards = [...root.querySelectorAll<HTMLElement>('[data-card]')];
  const steps = [...root.querySelectorAll<HTMLElement>('[data-step]')];
  const states = [...root.querySelectorAll<HTMLElement>('.state')];
  const wish = matchMedia('(prefers-reduced-motion: reduce)');
  let calm = wish.matches; // kept here: Chrome tells no change of a wish that is read again in every frame
  let picture: Picture;
  try {
    picture = open(canvas, tale);
  } catch {
    root.classList.remove('is-live'); // no 3D here: the words alone
    return;
  }

  let [t, clock, before, frame, playing] = [calm ? STILL : 0, 0, 0, 0, !calm];
  // the hand: whether it has the time, how much of the film has gone away for it, where it is, and where it wants to be
  let [hand, much, when, want, pulls] = [false, 0, NOW, NOW, false];
  let [card, step] = [-2, -1];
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
  /** Where the time stands: in the hand, or in the film. When the hand lets it go, it goes back to the film softly. */
  const stands = () => (hand ? when : lerp(at(t).when, when, ease.inOut(much)));
  const draw = () => {
    const now = held(at(t), stands(), ease.inOut(much));
    picture.draw(now, t, clock);
    root.style.setProperty('--sky', css(worldOf(now).top));
    root.style.setProperty('--when', String(now.when / NOW));
    root.toggleAttribute('data-lost', now.wind > 0.5);
    if (!pulls) slider.value = String(now.when);
    const beat = BEATS.findLastIndex(({ from, to }) => t >= from && t <= to);
    root.toggleAttribute('data-hand', hand);
    root.toggleAttribute('data-invites', !hand && [0, BEATS.length - 1].includes(beat) && now.when > NOW - 0.05);
    root.toggleAttribute('data-tells', !hand && [0, BEATS.length - 1].includes(beat));
    root.toggleAttribute('data-state', hand || !!BEATS[beat]?.state);
    if (card !== (hand ? -1 : beat)) {
      card = hand ? -1 : beat;
      cards.forEach((each, i) => each.classList.toggle('on', i === card));
    }
    const near = clamp(Math.round(now.when), 0, NOW);
    if (near === step) return;
    step = near;
    steps.forEach((each, i) => each.classList.toggle('on', i === step));
    slider.setAttribute('aria-valuetext', steps[step]!.dataset['step']!);
  };
  const tick = (now: number) => {
    const passed = Math.min(0.05, (now - before) / 1000 || 0);
    before = now;
    const moves = playing && t < T.end;
    pace = calm ? 0 : clamp(pace + (moves || pulls ? passed : -passed) / 0.8);
    clock += passed * pace;
    if (moves) {
      t = Math.min(T.end, t + passed);
      if (t === T.end) say();
    }
    much = calm ? Number(hand) : clamp(much + (hand ? passed : -passed) / 0.8);
    when = calm || Math.abs(want - when) < 0.002 ? want : when + (want - when) * (1 - Math.exp(-passed * 11));
    draw();
    // when nothing moves, nothing is drawn
    frame = seen() && (moves || pace > 0 || pulls || when !== want || (hand ? much < 1 : much > 0)) ? requestAnimationFrame(tick) : 0;
    if (root.toggleAttribute('data-moves', frame > 0) !== moved) root.dispatchEvent(new Event('film:turn', { bubbles: true }));
    moved = frame > 0;
  };
  const wake = () => { if (seen() && !frame) { before = performance.now(); frame = requestAnimationFrame(tick); } };
  const go = (to: number, on = playing) => {
    [t, playing] = [to, on];
    say();
    draw();
    wake();
  };
  /** The visitor takes the time, and wants to be at a step. */
  const take = (to: number) => {
    if (!hand) [when, hand] = [stands(), true];
    [want, asked] = [clamp(to, 0, NOW), true];
    root.dataset['taken'] = '';
    go(t, false);
  };

  // ---- The slider. The whole line can be pulled, and it is easier to hit than its small knob. The keys go from step to step.
  const place = ({ clientX }: PointerEvent) => {
    const { left, width } = slider.getBoundingClientRect();
    const knob = parseFloat(getComputedStyle(line).getPropertyValue('--knob'));
    return clamp((clientX - left - knob / 2) / (width - knob)) * NOW;
  };
  line.addEventListener('pointerdown', (event) => {
    if (event.button) return;
    line.setPointerCapture(event.pointerId);
    pulls = true;
    slider.focus({ preventScroll: true });
    take(place(event));
    slider.value = String(want);
    event.preventDefault();
  });
  line.addEventListener('pointermove', (event) => {
    if (!pulls) return;
    take(place(event));
    slider.value = String(want);
  });
  const leave = () => {
    if (!pulls) return;
    pulls = false;
    take(Math.round(want)); // it comes to rest on a step
  };
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) line.addEventListener(end, leave);
  slider.addEventListener('keydown', (event) => {
    const from = Math.round(hand ? want : stands());
    const to = { ArrowLeft: from - 1, ArrowDown: from - 1, ArrowRight: from + 1, ArrowUp: from + 1, PageDown: from - 5, PageUp: from + 5, Home: 0, End: NOW }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    take(to);
  });
  slider.addEventListener('input', () => { if (!pulls) take(Number(slider.value)); }); // a screen reader sets it by itself

  const sizes = new ResizeObserver(() => {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    const above = Number(getComputedStyle(root).getPropertyValue('--above')); // the style sheet says where the words stand, and the eye follows
    const ends = (all: readonly HTMLElement[]) => Math.max(...all.map((each) => each.offsetTop + each.offsetHeight));
    const tells = cards.filter((_, i) => i === 0 || i === cards.length - 1);
    picture.resize(width, height, Math.min(devicePixelRatio, 2), above ? {
      told: { words: ends(tells), below: height - line.parentElement!.offsetTop },
      along: { words: ends(cards.filter((each) => !tells.includes(each))), below: height - Math.min(...states.map((each) => each.offsetTop)) },
    } : undefined);
    draw();
  });
  for (const each of [canvas, ...cards]) sizes.observe(each); // the words can change place when the canvas keeps its size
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
    [asked, hand] = [true, on ? false : hand];
    go(t >= T.end ? 0 : t, on);
  });
  // a link that has the focus must not leave while it is about to be pressed
  one('.film-cards').addEventListener('focusin', () => go(t, false));
  wish.addEventListener('change', () => {
    calm = wish.matches;
    if (calm) go(t, false);
  });
  // for tools that look at one moment of it: a second of the film, or a step in the hand
  root.addEventListener('film:to', (event) => { hand = false; much = 0; go((event as CustomEvent<number>).detail, false); });
  root.addEventListener('film:step', (event) => { take((event as CustomEvent<number>).detail); [when, much] = [want, 1]; draw(); });
  say();
  root.dataset['ready'] = '';
}
