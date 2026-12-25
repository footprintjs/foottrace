/** Lets a reader pull the hand of the watch. The mark that it comes to is chosen, as if it had been clicked. How all of it looks then is in turn.css. */
import { clamp } from '../film/math.ts';

/** Where the hand goes when a pointer pulls it to `points`, 0..`all` from the top. It stops at the first step and at the last one, and does not go over the top from one to the other. */
export const pulled = (at: number, points: number, all: number): number => clamp(points + (Math.abs(points - at) > all / 2 ? Math.sign(at - points) * all : 0), 1, all);

export function turn(root: HTMLElement): void {
  const grip = root.querySelector<HTMLElement>('[data-grip]')!;
  const marks = [...root.querySelectorAll<HTMLInputElement>('input[name="step"]')];
  const all = marks.length;
  let at = all;

  const pull = ({ clientX, clientY }: PointerEvent) => {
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

  // the names of other steps are labels: with a script they can be reached with the keyboard too
  for (const label of root.querySelectorAll<HTMLLabelElement>('article label')) {
    label.tabIndex = 0;
    label.setAttribute('role', 'button');
    label.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); label.click(); } });
  }
}
