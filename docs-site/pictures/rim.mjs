/** Draws the small parts of the clock tower: the frame of a box, of stone or of iron, the screws of a plate and the dial of what opens: node pictures/rim.mjs. Where they are used: src/parts/parts.css. */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/*
 * A frame is cut into nine pieces: four corners that stay as they are, and four sides that are stretched (`border-image`).
 * So one small file fits around a box of any size. Its sides are the same all along, like a moulding from a carpenter.
 * They are not repeated: on some screens the browser would then draw a thin line where one piece ends.
 */
const CORNER = 30;
const SIDE = 40;
const ALL = 2 * CORNER + SIDE;
const short = (n) => +n.toFixed(2);
/** `share` of the way from one colour to the other. */
const mix = (one, other, share) => `#${[1, 3, 5].map((i) => { const [a, b] = [one, other].map((hex) => parseInt(hex.slice(i, i + 2), 16)); return Math.round(a + (b - a) * share).toString(16).padStart(2, '0'); }).join('')}`;

/** Light comes from above, so a side is lighter or darker than the stone itself. */
const SIDES = [[0, 0.2, '#fff4dc'], [90, 0.1, '#0a1226'], [180, 0.34, '#0a1226'], [270, 0.06, '#fff4dc']];

/** `layers`: from the outer edge to the inner one, how wide each strip of the moulding is, and its colour. `stud`: a brass nail in each corner. */
export function frame({ layers, round, stud }) {
  const wide = layers.reduce((all, [width]) => all + width, 0);
  const sides = SIDES.map(([turned, share, light]) => {
    let from = 0;
    const strips = layers.map(([width, colour]) => {
      const at = from;
      from += width;
      // a side ends in a slant, where it meets the next one
      return `<path fill="${mix(colour, light, share)}" d="M${short(at)} ${short(at)}H${short(ALL - at)}L${short(ALL - from)} ${short(from)}H${short(from)}Z"/>`;
    }).join('');
    return `<g transform="rotate(${turned} ${ALL / 2} ${ALL / 2})">${strips}</g>`;
  }).join('');
  const seams = [0, 90, 180, 270].map((turned) => `<path transform="rotate(${turned} ${ALL / 2} ${ALL / 2})" d="M1 1L${short(wide - 0.8)} ${short(wide - 0.8)}"/>`).join('');
  const nail = ([x, y]) => `<circle cx="${x}" cy="${y}" r="${stud + 0.45}" fill="#0a1226" fill-opacity=".8"/><circle cx="${x}" cy="${y}" r="${stud}" fill="url(#n)"/>`;
  const at = short(wide * 0.5);
  const nails = stud ? [[at, at], [ALL - at, at], [ALL - at, ALL - at], [at, ALL - at]].map(nail).join('') : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${3 * ALL}" height="${3 * ALL}" viewBox="0 0 ${ALL} ${ALL}"><defs><clipPath id="c"><rect width="${ALL}" height="${ALL}" rx="${round}"/></clipPath>${
    stud ? '<radialGradient id="n" cx=".36" cy=".3" r=".8"><stop stop-color="#fff0c4"/><stop offset=".5" stop-color="#d8993f"/><stop offset="1" stop-color="#7a4a14"/></radialGradient>' : ''
  }</defs><g clip-path="url(#c)">${sides}<g stroke="#0a1226" stroke-opacity=".5" stroke-width=".5">${seams}</g>${nails}</g></svg>\n`;
}
/** Two screws are never turned the same way. */
export const screw = (turned) => `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30" viewBox="0 0 10 10"><defs><linearGradient id="a" x2=".6" y2="1"><stop stop-color="#ffe9b8"/><stop offset=".5" stop-color="#c58a37"/><stop offset="1" stop-color="#5e390d"/></linearGradient></defs><circle cx="5" cy="5" r="4.9" fill="#0a1226" fill-opacity=".7"/><circle cx="5" cy="5" r="4.1" fill="url(#a)"/><g transform="rotate(${turned} 5 5)"><path d="M1.2 5h7.6" stroke="#2c1703" stroke-width="1.25"/><path d="M1.2 5.85h7.6" stroke="#fff3cf" stroke-opacity=".55" stroke-width=".4"/></g></svg>\n`;
/** Its hand points at three. The page turns all of it: a dial looks the same from every side, so only its hand seems to move. */
const smallDial = () => `<svg xmlns="http://www.w3.org/2000/svg" width="66" height="66" viewBox="0 0 22 22" fill="none"><circle cx="11" cy="11" r="9.4" fill="#fbf4e4" stroke="#0a1226" stroke-width="3"/><circle cx="11" cy="11" r="9.5" stroke="#3b5fae" stroke-width="2"/><path d="${
  Array.from({ length: 12 }, (_, i) => { const a = (i * Math.PI) / 6; return `M${short(11 + 7.6 * Math.cos(a))} ${short(11 + 7.6 * Math.sin(a))}L${short(11 + 6 * Math.cos(a))} ${short(11 + 6 * Math.sin(a))}`; }).join('')
}" stroke="#14213f" stroke-opacity=".7" stroke-width=".8"/><path d="M8.6 11 11.4 9.4 18 11 11.4 12.6Z" fill="#a8330c"/><circle cx="11" cy="11" r="1.1" fill="#14213f"/></svg>\n`;

/** The stone around a large box, and the thin iron around one with words. The last strip of both is brass. */
const STONE = [[0.7, '#0a1226'], [1.3, '#aaa494'], [0.7, '#6e6a62'], [2.5, '#8e887b'], [0.7, '#5a5750'], [1.7, '#9c9688'], [0.6, '#2b2d33'], [0.9, '#d8a04a'], [0.4, '#0a1226']];
const IRON = [[0.6, '#050a16'], [0.9, '#4668b4'], [2, '#25427f'], [0.5, '#0d1a35'], [0.7, '#d8a04a'], [0.3, '#050a16']];
export const PARTS = {
  'rim.svg': frame({ layers: STONE, round: 3, stud: 1.7 }), 'rim-fine.svg': frame({ layers: IRON, round: 2.4 }),
  'screw.svg': screw(35), 'screw-other.svg': screw(-20), 'small-dial.svg': smallDial(),
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const to = (name) => fileURLToPath(new URL(`../src/parts/${name}`, import.meta.url));
  for (const [name, svg] of Object.entries(PARTS)) writeFileSync(to(name), svg);
  console.log('bytes:', Object.fromEntries(Object.keys(PARTS).map((name) => [name, readFileSync(to(name)).length])));
}
