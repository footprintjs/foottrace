/** Lets a reader pull the hand of the clock. The mark that it comes to is chosen, as if it had been clicked. How all of it looks then is in turn.css. */
import { clamp } from '../film/math.ts';

/** Where the hand goes when a pointer pulls it to `points`, 0..`all` from the top. It stops at the first step and at the last one, and does not go over the top from one to the other. */
export const pulled = (at: number, points: number, all: number): number => clamp(points + (Math.abs(points - at) > all / 2 ? Math.sign(at - points) * all : 0), 1, all);

/**
 * The name of a step is a label. With a script it can be reached with the keyboard too, and the page stays where it is: on a
 * phone the browser would scroll up to the clock, and away from what somebody reads. `then` is what else happens.
 */
export function pressed(label: HTMLLabelElement, then: (mark: HTMLInputElement) => void): void {
  label.tabIndex = 0;
  label.setAttribute('role', 'button');
  label.addEventListener('click', (event) => {
    event.preventDefault();
    const mark = label.control as HTMLInputElement;
    mark.checked = true;
    then(mark);
    mark.focus({ preventScroll: true });
  });
  label.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); label.click(); } });
}

export function turn(root: HTMLElement): void {
  const grip = root.querySelector<HTMLElement>('[data-grip]')!;
  const marks = [...root.querySelectorAll<HTMLInputElement>('input[name="step"]')];
  const all = marks.length;
  let at = all;
  /** Somebody turned it, so it does not have to show any more that it can be turned. */
  const known = () => root.removeAttribute('data-shows');

  const pull = ({ clientX, clientY }: PointerEvent) => {
    known();
    const { left, top, width, height } = grip.parentElement!.getBoundingClientRect();
    at = pulled(at, ((Math.atan2(clientX - left - width / 2, top + height / 2 - clientY) / (2 * Math.PI) + 1) % 1) * all, all);
    root.style.setProperty('--at', at.toFixed(3));
    marks[Math.round(at) - 1]!.checked = true;
  };
  const drop = () => {
    if (!root.hasAttribute('data-pulled')) return;
    root.removeAttribute('data-pulled');
    root.style.removeProperty('--at'); // and it goes to its mark
    marks[Math.round(at) - 1]!.focus({ preventScroll: true });
  };
  grip.addEventListener('pointerdown', (event) => {
    if (event.button) return;
    event.preventDefault();
    grip.setPointerCapture(event.pointerId);
    at = marks.findIndex(({ checked }) => checked) + 1;
    root.setAttribute('data-pulled', '');
    pull(event);
  });
  grip.addEventListener('pointermove', (event) => { if (root.hasAttribute('data-pulled')) pull(event); });
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) grip.addEventListener(end, drop);
  root.setAttribute('data-pulls', '');

  for (const label of root.querySelectorAll<HTMLLabelElement>('article label')) pressed(label, known);

  // when the clock is seen for the first time, its hand shows that it can go back
  new IntersectionObserver((all, sees) => { if (all.at(-1)!.isIntersecting) { root.setAttribute('data-shows', ''); sees.disconnect(); } }, { threshold: 0.8 }).observe(grip.closest('fieldset')!);
  root.addEventListener('change', known);
}
