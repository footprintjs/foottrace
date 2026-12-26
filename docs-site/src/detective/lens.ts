/** Lets a reader pull the lens over the street. What it finds is written into the case file. Where the glass is, detective.css works out from two numbers. */
import { pressed } from '../clock/turn.ts';
import { clamp } from '../film/math.ts';
import type { Spot } from './plan.ts';

/** Which print is below the middle of the glass: the nearest one, if it is near enough. `ratio` is how high the picture is for each part of its width, and `near` is in parts of its width. */
export function under([x, y]: Spot, spots: readonly Spot[], ratio: number, near: number): number | undefined {
  const far = spots.map(([a, b]) => Math.hypot(a - x, (b - y) * ratio));
  const least = Math.min(...far);
  return least <= near ? far.indexOf(least) : undefined;
}
/** Where the lens waits at the beginning: beside the way. */
const START: Spot = [0.82, 0.17];
const GLIDES = 850;

export function lens(root: HTMLElement): void {
  const one = <T extends HTMLElement>(name: string) => root.querySelector<T>(name)!;
  const [street, held, subtitle, next, again] = [one('.street'), one('[data-lens]'), one('[data-subtitle]'), one<HTMLButtonElement>('[data-next]'), one<HTMLButtonElement>('[data-again]')];
  const spots = JSON.parse(root.dataset['spots']!) as { tall: Spot[]; wide: Spot[] };
  const other = JSON.parse(root.dataset['other']!) as Record<string, string>;
  const clues = [...root.querySelectorAll<HTMLElement>('[data-print]')];
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const here = () => { const { width, height } = street.getBoundingClientRect(); return { width, height, spots: width > height ? spots.wide : spots.tall }; };

  let [place, moves, asked, known] = [START, 0, 0, false];
  const say = (text: string) => { if (subtitle.textContent !== text) subtitle.textContent = text; };
  const many = () => clues.filter((clue) => clue.classList.contains('found')).length;
  /** What is told while there is only snow below the glass. */
  const count = () => { const n = many(); return n === 0 ? 'Pull the lens over the prints.' : n < clues.length ? `${n} of ${clues.length} found.` : 'All of them are found.'; };

  /** `passes` while the lens goes somewhere by itself: what it only passes is not found. */
  function look(to: Spot, passes = false) {
    place = to;
    street.style.setProperty('--x', to[0].toFixed(4));
    street.style.setProperty('--y', to[1].toFixed(4));
    const { width, height, spots: all } = here();
    if (!width || passes) return;
    const print = under(to, all, height / width, (held.clientWidth / width) * 0.19);
    const clue = clues.find(({ dataset }) => dataset['print'] === String(print));
    clue?.classList.add('found');
    for (const each of clues) each.toggleAttribute('data-here', each === clue);
    say(clue?.querySelector('p')!.textContent ?? other[String(print)] ?? count());
    next.textContent = many() < clues.length ? 'Follow the prints' : 'Look once more';
  }
  function glide(to: Spot) {
    cancelAnimationFrame(moves);
    if (calm.matches) return look(to);
    const [from, begins] = [place, performance.now()];
    const step = (now: number) => {
      const t = clamp((now - begins) / GLIDES);
      const e = t * t * (3 - 2 * t);
      look([from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e], t < 1);
      if (t < 1) moves = requestAnimationFrame(step);
    };
    moves = requestAnimationFrame(step);
  }
  const follow = () => { glide(here().spots[Number(clues[asked % clues.length]!.dataset['print'])]!); asked += 1; };

  next.addEventListener('click', () => { known = true; follow(); });
  again.addEventListener('click', () => {
    known = true;
    asked = 0;
    for (const clue of clues) clue.classList.remove('found');
    glide(START);
  });

  // a hand can pull the lens, or touch the place where it should go
  let grip: readonly [x: number, y: number, place: Spot] | undefined;
  held.addEventListener('pointerdown', (event) => {
    if (event.button) return;
    event.preventDefault();
    known = true;
    cancelAnimationFrame(moves);
    held.setPointerCapture(event.pointerId);
    grip = [event.clientX, event.clientY, place];
  });
  held.addEventListener('pointermove', ({ clientX, clientY }) => {
    if (!grip) return;
    const [{ width, height }, [x, y, from]] = [here(), grip];
    look([clamp(from[0] + (clientX - x) / width, 0.03, 0.97), clamp(from[1] + (clientY - y) / height, 0.03, 0.97)]);
  });
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) held.addEventListener(end, () => { grip = undefined; });
  street.addEventListener('click', ({ clientX, clientY, target }) => {
    if (held.contains(target as Node)) return;
    known = true;
    const { left, top, width, height } = street.getBoundingClientRect();
    glide([(clientX - left) / width, (clientY - top) / height]);
  });

  // from a clue to its moment: the clock goes to that step, and the page goes to the clock
  for (const label of root.querySelectorAll<HTMLLabelElement>('[data-step]')) pressed(label, (mark) => mark.closest('.both')!.scrollIntoView({ behavior: calm.matches ? 'instant' : 'smooth' }));

  root.setAttribute('data-live', '');
  held.hidden = one('[data-asks]').hidden = false;
  look(START);
  new ResizeObserver(() => look(place)).observe(street);
  // when the street is seen for the first time, the lens goes to the first print by itself, and shows what it is for
  new IntersectionObserver((all, sees) => {
    if (!all.at(-1)!.isIntersecting) return;
    sees.disconnect();
    if (!known && !calm.matches) setTimeout(() => { if (!known) follow(); }, 700);
  }, { threshold: 0.6 }).observe(street);
}
