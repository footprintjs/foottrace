/** Draws the small parts of the watch: the rim of a case, the screws of a plate and the dial of what opens: node pictures/rim.mjs. Where they are used: src/watch/parts.css. */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/*
 * A rim is cut into nine pieces: four corners that stay as they are, and four sides that are repeated (`border-image`).
 * So one small file fits around a box of any size. The marks have the same distance everywhere, around the corners too.
 */
const CORNER = 30;
const SIDE = 40;
const ALL = 2 * CORNER + SIDE;
/** The marks: how far apart, and how many a side has. The one in the middle is a long one. */
const APART = 8;
const MARKS = SIDE / APART;
/** An edge has light from above. */
const BRASS = { top: '#ffe2a0', sides: '#d8993f', bottom: '#8d5a1c', shadow: '#2a1604', shine: '#fff6da' };
const short = (n) => +n.toFixed(2);

/** `ring`: how wide the metal is. `beads`: the milled edge around it. `ink`: the colour of the marks. */
export function rim({ ring, beads, gap, marks: [small, long], ink, seen: [faint, clear] }) {
  const edge = beads ? 1.5 : 0.6;
  const outer = CORNER - 2;
  const at = edge + ring / 2; // the middle of the metal
  const r = outer - at;
  const [near, far, start, end] = [at, ALL - at, at + r, ALL - at - r].map(short);
  const over = 0.4; // the pieces lie over each other a little, so that no line is seen between them
  const metal = (d, colour) => `<path d="${d}" stroke="${colour}" stroke-width="${ring}"/>`;
  const around = (inset, width, more) => `<rect x="${short(inset)}" y="${short(inset)}" width="${short(ALL - 2 * inset)}" height="${short(ALL - 2 * inset)}" rx="${short(outer - inset)}" stroke-width="${width}" ${more}/>`;
  const turn = (id, [x1, y1], [x2, y2], from, to) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"><stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient>`;
  const { top, sides, bottom, shadow, shine } = BRASS;
  const lines = { small: '', long: '' };
  const mark = (x, y, dx, dy, isLong = false) => { const l = isLong ? long : small; lines[isLong ? 'long' : 'small'] += `M${short(x)} ${short(y)}l${short(dx * l)} ${short(dy * l)}`; };
  const from = edge + ring + gap;
  for (let i = 0; i < MARKS; i += 1) {
    const [p, isLong] = [CORNER + (i + 0.5) * APART, i === (MARKS - 1) / 2];
    mark(p, from, 0, 1, isLong); mark(p, ALL - from, 0, -1, isLong); mark(from, p, 1, 0, isLong); mark(ALL - from, p, -1, 0, isLong);
  }
  const bend = outer - from;
  const round = Math.round(((bend * Math.PI) / 2 + APART / 2) / APART);
  for (const [x, y, turned] of [[outer, outer, 180], [ALL - outer, outer, 270], [ALL - outer, ALL - outer, 0], [outer, ALL - outer, 90]]) {
    for (let i = 0; i < round; i += 1) {
      const a = ((turned + ((i + 0.5) / round) * 90) * Math.PI) / 180;
      mark(x + bend * Math.cos(a), y + bend * Math.sin(a), -Math.cos(a), -Math.sin(a));
    }
  }
  const bow = `A${short(r)} ${short(r)} 0 0 1`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${3 * ALL}" height="${3 * ALL}" viewBox="0 0 ${ALL} ${ALL}" fill="none"><defs>${
    turn('a', [near, start], [start, near], sides, top)}${turn('b', [end, near], [far, start], top, sides)}${turn('c', [far, end], [end, far], sides, bottom)}${turn('d', [start, far], [near, end], bottom, sides)}</defs>${
    beads ? around(0.9, 1.5, `stroke="${sides}" stroke-linecap="round" stroke-dasharray="0 2.5"`) : ''}${
    around(at, ring + 1.3, `stroke="${shadow}"`)}${
    metal(`M${short(start - over)} ${near}H${short(end + over)}`, top)}${metal(`M${far} ${short(start - over)}V${short(end + over)}`, sides)}${metal(`M${short(end + over)} ${far}H${short(start - over)}`, bottom)}${metal(`M${near} ${short(end + over)}V${short(start - over)}`, sides)}${
    metal(`M${near} ${start}${bow} ${start} ${near}`, 'url(#a)')}${metal(`M${end} ${near}${bow} ${far} ${start}`, 'url(#b)')}${metal(`M${far} ${end}${bow} ${end} ${far}`, 'url(#c)')}${metal(`M${start} ${far}${bow} ${near} ${end}`, 'url(#d)')}${
    around(edge + ring * 0.32, 0.55, `stroke="${shine}" stroke-opacity=".75"`)}<path d="${lines.small}" stroke="${ink}" stroke-opacity="${faint}" stroke-width=".9"/><path d="${lines.long}" stroke="${ink}" stroke-opacity="${clear}" stroke-width="1.5"/></svg>\n`;
}
/** Two screws are never turned the same way. */
export const screw = (turned) => `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30" viewBox="0 0 10 10"><defs><linearGradient id="a" x2=".6" y2="1"><stop stop-color="#ffe9b8"/><stop offset=".5" stop-color="#c58a37"/><stop offset="1" stop-color="#5e390d"/></linearGradient></defs><circle cx="5" cy="5" r="4.9" fill="#02051a" fill-opacity=".7"/><circle cx="5" cy="5" r="4.1" fill="url(#a)"/><g transform="rotate(${turned} 5 5)"><path d="M1.2 5h7.6" stroke="#2c1703" stroke-width="1.25"/><path d="M1.2 5.85h7.6" stroke="#fff3cf" stroke-opacity=".55" stroke-width=".4"/></g></svg>\n`;
/** Its hand points at three. The page turns all of it: a dial looks the same from every side, so only its hand seems to move. */
const smallDial = (ink) => `<svg xmlns="http://www.w3.org/2000/svg" width="66" height="66" viewBox="0 0 22 22" fill="none"><circle cx="11" cy="11" r="9.6" stroke="#2a1604" stroke-width="2.6"/><circle cx="11" cy="11" r="9.7" stroke="#d8993f" stroke-width="1.7"/><path d="${
  Array.from({ length: 12 }, (_, i) => { const a = (i * Math.PI) / 6; return `M${short(11 + 7.6 * Math.cos(a))} ${short(11 + 7.6 * Math.sin(a))}L${short(11 + 6 * Math.cos(a))} ${short(11 + 6 * Math.sin(a))}`; }).join('')
}" stroke="${ink}" stroke-opacity=".55" stroke-width=".8"/><path d="M8.6 11 11.4 9.4 18 11 11.4 12.6Z" fill="#ffc247" stroke="#2a1604" stroke-width=".4"/><circle cx="11" cy="11" r="1.1" fill="#fff6da"/></svg>\n`;

const NIGHT = { ink: '#f4f7ff', seen: [0.5, 0.85] };
const DAY = { ink: '#14204a', seen: [0.42, 0.7] };
const WIDE = { ring: 3.4, beads: true, gap: 3.6, marks: [3.6, 6.4] };
const FINE = { ring: 1.6, beads: false, gap: 2.6, marks: [2.8, 5] };
export const PARTS = {
  'rim.svg': rim({ ...WIDE, ...NIGHT }), 'rim-fine.svg': rim({ ...FINE, ...NIGHT }), 'rim-fine-day.svg': rim({ ...FINE, ...DAY }),
  'screw.svg': screw(35), 'screw-other.svg': screw(-20), 'small-dial.svg': smallDial(NIGHT.ink),
};
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [name, svg] of Object.entries(PARTS)) writeFileSync(new URL(`../src/watch/${name}`, import.meta.url), svg);
  console.log('bytes:', Object.fromEntries(Object.entries(PARTS).map(([name, { length }]) => [name, length])));
}
