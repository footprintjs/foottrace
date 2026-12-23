/**
 * Plays the pictures of a page. Only one of them moves at a time, so that the eye can rest: each one shows its steps, stays
 * as it is at the end, and then it is the turn of the next one in the window. When all of them had their turn, nothing
 * moves for a while. While the film of the page moves, they wait.
 */
const [STEP, REST, QUIET] = [1500, 1600, 6000];

export function play(page: ParentNode) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const buttons = page.querySelectorAll<HTMLButtonElement>('[data-play-pictures]');
  const all = [...page.querySelectorAll<HTMLElement>('[data-shot]')].map((shot) => ({
    shot,
    /** What belongs to it: on a tile the pointer may be over the words too. */
    home: shot.closest<HTMLElement>('[data-tile]') ?? shot,
    steps: [...shot.querySelectorAll('.step')],
    seen: false,
    turn: 0,
  }));
  type One = (typeof all)[number];
  let [on, now, step, turns, wait]: [boolean, One | undefined, number, number, number] = [true, undefined, 0, 0, 0];
  let rested = false;

  /** Shows a step. 0 is the picture before anything happens. */
  const show = ({ steps, home }: One, n: number) => {
    const said = home.querySelectorAll('[data-said]');
    steps.forEach((one, i) => {
      one.classList.toggle('was', one.classList.contains('on') && i !== n - 1 && n > 0);
      one.classList.toggle('on', i === n - 1);
    });
    said.forEach((one, i) => one.classList.toggle('on', i === Math.min(n, said.length) - 1));
  };
  const next = () => {
    clearTimeout(wait);
    if (!on || calm.matches || document.hidden || page.querySelector('[data-moves]')) return;
    if (now && step < now.steps.length) {
      show(now, (step += 1));
      wait = window.setTimeout(next, step === now.steps.length ? REST : STEP);
      return;
    }
    // the one that waits for the longest time, from top to bottom
    const one = all.filter(({ seen }) => seen).sort((a, b) => a.turn - b.turn)[0];
    now = undefined;
    if (!one) return;
    if (one.turn > 0 && !rested) {
      rested = true;
      wait = window.setTimeout(next, QUIET);
      return;
    }
    [now, rested] = [one, false];
    now.turn = turns += 1;
    show(now, (step = 0));
    wait = window.setTimeout(next, STEP * 0.7);
  };
  /** Leaves it as it is at its end. */
  const finish = () => {
    if (now) show(now, now.steps.length);
    now = undefined;
  };
  const say = () => buttons.forEach((button) => {
    button.hidden = calm.matches;
    button.dataset['state'] = on ? 'playing' : 'paused';
    button.lastElementChild!.textContent = on ? 'Pause the pictures' : 'Play the pictures';
  });

  const watch = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      const one = all.find(({ shot }) => shot === target)!;
      one.seen = isIntersecting;
      if (!isIntersecting && one === now) finish();
    }
    if (!now) next();
  }, { threshold: 0.7 });
  for (const one of all) {
    watch.observe(one.shot);
    // the one that somebody looks at is the next
    one.home.addEventListener('pointerenter', ({ pointerType }) => {
      if (pointerType !== 'mouse' || one === now || !one.seen) return;
      finish();
      one.turn = 0;
      next();
    });
  }
  buttons.forEach((button) => button.addEventListener('click', () => {
    on = !on;
    say();
    if (on) next();
    else {
      clearTimeout(wait);
      finish();
    }
  }));
  calm.addEventListener('change', () => { finish(); say(); next(); });
  document.addEventListener('visibilitychange', () => { finish(); next(); });
  page.addEventListener('film:turn', () => { finish(); next(); });
  say();
}
