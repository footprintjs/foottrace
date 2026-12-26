/** Draws the small parts of the old clock: the wooden frame of a box, the screws of a plate, the dial of what opens, and the grain of the wood: node pictures/rim.mjs. Where they are used: src/parts/parts.css. */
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

/** Light comes from above, so a side is lighter or darker than the wood itself. */
const SIDES = [[0, 0.2, '#ffd9a0'], [90, 0.08, '#1d0d04'], [180, 0.34, '#1d0d04'], [270, 0.06, '#ffd9a0']];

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
  const nail = ([x, y]) => `<circle cx="${x}" cy="${y}" r="${stud + 0.45}" fill="#1d0d04" fill-opacity=".8"/><circle cx="${x}" cy="${y}" r="${stud}" fill="url(#n)"/>`;
  const at = short(wide * 0.5);
  const nails = stud ? [[at, at], [ALL - at, at], [ALL - at, ALL - at], [at, ALL - at]].map(nail).join('') : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${3 * ALL}" height="${3 * ALL}" viewBox="0 0 ${ALL} ${ALL}"><defs><clipPath id="c"><rect width="${ALL}" height="${ALL}" rx="${round}"/></clipPath>${
    stud ? '<radialGradient id="n" cx=".36" cy=".3" r=".8"><stop stop-color="#fff0c4"/><stop offset=".5" stop-color="#d8993f"/><stop offset="1" stop-color="#7a4a14"/></radialGradient>' : ''
  }</defs><g clip-path="url(#c)">${sides}<g stroke="#1d0d04" stroke-opacity=".5" stroke-width=".5">${seams}</g>${nails}</g></svg>\n`;
}
/** Two screws are never turned the same way. */
export const screw = (turned) => `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30" viewBox="0 0 10 10"><defs><linearGradient id="a" x2=".6" y2="1"><stop stop-color="#ffe9b8"/><stop offset=".5" stop-color="#c58a37"/><stop offset="1" stop-color="#5e390d"/></linearGradient></defs><circle cx="5" cy="5" r="4.9" fill="#1d0d04" fill-opacity=".7"/><circle cx="5" cy="5" r="4.1" fill="url(#a)"/><g transform="rotate(${turned} 5 5)"><path d="M1.2 5h7.6" stroke="#2c1703" stroke-width="1.25"/><path d="M1.2 5.85h7.6" stroke="#fff3cf" stroke-opacity=".55" stroke-width=".4"/></g></svg>\n`;
/** Its hand points at three. The page turns all of it: a dial looks the same from every side, so only its hand seems to move. */
const smallDial = () => `<svg xmlns="http://www.w3.org/2000/svg" width="66" height="66" viewBox="0 0 22 22" fill="none"><circle cx="11" cy="11" r="9.4" fill="#f7e8c8" stroke="#2a1604" stroke-width="3"/><circle cx="11" cy="11" r="9.5" stroke="#a9662f" stroke-width="2"/><path d="${
  Array.from({ length: 12 }, (_, i) => { const a = (i * Math.PI) / 6; return `M${short(11 + 7.6 * Math.cos(a))} ${short(11 + 7.6 * Math.sin(a))}L${short(11 + 6 * Math.cos(a))} ${short(11 + 6 * Math.sin(a))}`; }).join('')
}" stroke="#3a1d0c" stroke-opacity=".7" stroke-width=".8"/><path d="M8.6 11 11.4 9.4 18 11 11.4 12.6Z" fill="#a8330c"/><circle cx="11" cy="11" r="1.1" fill="#3a1d0c"/></svg>\n`;

/** The moulding of a large box, and the thin one of a box with words. The last strip of both is brass. */
const WALNUT = [[0.7, '#1d0d04'], [1.3, '#a4693a'], [0.7, '#5c3115'], [2.5, '#80491f'], [0.7, '#4a250f'], [1.7, '#8f5528'], [0.6, '#2a1407'], [0.9, '#d8a04a'], [0.4, '#1d0d04']];
const THIN = [[0.6, '#1d0d04'], [0.9, '#a4693a'], [2, '#7a441d'], [0.5, '#2a1407'], [0.7, '#d8a04a'], [0.3, '#1d0d04']];
export const PARTS = {
  'rim.svg': frame({ layers: WALNUT, round: 3, stud: 1.7 }), 'rim-fine.svg': frame({ layers: THIN, round: 2.4 }),
  'screw.svg': screw(35), 'screw-other.svg': screw(-20), 'small-dial.svg': smallDial(),
};

/** The grain of wood, for `background`: dark and light lines with nothing behind them, so it lies on wood of any colour. The picture repeats without a seam. */
export const GRAIN = { wide: 320, high: 96 };
export function grain() {
  const { wide, high } = GRAIN;
  const pixels = new Uint8Array(wide * high * 4);
  const wave = (x, y, across, up, begins) => Math.sin(2 * Math.PI * ((across * x) / wide + (up * y) / high) + begins); // whole numbers, so both edges meet
  for (let y = 0; y < high; y += 1) for (let x = 0; x < wide; x += 1) {
    const bent = 3.1 * wave(x, y, 1, 0, 0.4) + 2.2 * wave(x, y, 2, 1, 2.1) + 1.1 * wave(x, y, 3, -2, 4.4) + 0.5 * wave(x, y, 7, 1, 1.3);
    const rings = Math.sin((2 * Math.PI * 9 * (y + bent)) / high + 1.6 * wave(x, y, 1, 1, 5));
    const fine = Math.sin((2 * Math.PI * 31 * (y + 0.6 * bent)) / high + 2.4 * wave(x, y, 2, -1, 0.7));
    const pores = Math.max(0, wave(x, y, 11, 24, 0.2) * wave(x, y, -7, 17, 3.3) - 0.62) * 1.6;
    const is = 0.55 * rings + 0.32 * fine - pores;
    const dark = is < 0.12;
    pixels.set(dark ? [30, 12, 4] : [255, 205, 145], (y * wide + x) * 4);
    pixels[(y * wide + x) * 4 + 3] = Math.round(255 * Math.min(1, dark ? 0.34 * (0.12 - is) : 0.13 * (is - 0.12)));
  }
  return pixels;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { default: sharp } = await import('sharp');
  const to = (name) => fileURLToPath(new URL(`../src/parts/${name}`, import.meta.url));
  for (const [name, svg] of Object.entries(PARTS)) writeFileSync(to(name), svg);
  await sharp(grain(), { raw: { width: GRAIN.wide, height: GRAIN.high, channels: 4 } }).webp({ quality: 70, alphaQuality: 60, effort: 6 }).toFile(to('grain.webp'));
  console.log('bytes:', Object.fromEntries([...Object.keys(PARTS), 'grain.webp'].map((name) => [name, readFileSync(to(name)).length])));
}
