/** One moment for each step, as if somebody had stopped the time in it. Each one stands on a piece of snow that floats in its watch. */
import { CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshStandardMaterial, Shape, SphereGeometry, type BufferGeometry, type Object3D } from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { ball, box, brick, halo, lamp, paint, put, ring, rod, solid, words, type V } from '../../film/look.ts';
import { noise } from '../../film/math.ts';
import * as old from '../../home-film/plan.ts';
import { helperOf } from '../../home-film/scene/helper.ts';
import { board } from '../../home-film/scene/stage.ts';
import { theSled } from '../../home-film/scene/things.ts';
import type { Told } from '../steps.ts';
import { LOCK, SEND, appOf, letter, pointer, rowAt } from './app.ts';
import { METAL } from './metal.ts';
import { snowy } from './snow.ts';

/** The snow of an island is this high above the middle of its watch. */
const FLOOR = -1.06;
const [PERSON, AGENT, WOOD] = ['#ffb524', '#7fb0ff', '#8a5636'];
type Moves = (clock: number) => void;

/** A piece of snow with ice under it. */
function isle(to: Object3D, seed: number, r = 1.5): void {
  const shape: BufferGeometry = new SphereGeometry(1, 44, 30);
  shape.deleteAttribute('uv');
  shape.deleteAttribute('normal');
  const spots = shape.attributes.position!;
  for (let i = 0; i < spots.count; i++) {
    const [x, y, z] = [spots.getX(i), spots.getY(i), spots.getZ(i)];
    const flat = Math.hypot(x, z) || 1e-6;
    const [ax, az] = [x / flat, z / flat];
    const edge = 1 + (noise(ax * 1.5 + seed, az * 1.5 + seed) - 0.5) * 0.36;
    const up = y >= 0 ? Math.min(y, 0.32) * 0.42 + (noise(x * 2.6 + seed, z * 2.6) - 0.5) * 0.05 : -((-y) ** 1.25) * (0.24 + noise(ax * 2.4 + seed, az * 2.4 + 5) * 0.5) - (noise(x * 5 + 9, z * 5 + seed) - 0.5) * 0.16 * -y;
    spots.setXYZ(i, x * r * edge, up, z * r * 0.82 * edge);
  }
  const smooth = mergeVertices(shape, 1e-4);
  smooth.computeVertexNormals();
  const one = put(to, new Mesh(smooth, snowy(true)), [0, FLOOR - 0.12, 0]);
  one.castShadow = one.receiveShadow = true;
}

/** Prints of the things from the yard are larger than an island, so they get a small yard of their own. */
function yard(to: Object3D, small: number, from: { readonly x: number; readonly z: number }, x: number, z: number, y = 0): Group {
  const one = put(to, new Group(), [x - from.x * small, FLOOR + y - old.high(from.x, from.z) * small, z - from.z * small]);
  one.scale.setScalar(small);
  return one;
}

/** Step 9. The sled is chosen, and the parcel is not on it yet: it hangs in the air. */
function sled(to: Object3D): Moves {
  isle(to, 3);
  const own = yard(to, 0.62, { x: 0, z: 0 }, 0.12, 0.35, 0.02);
  const parcel = theSled(own, { x: 0, z: 0, turn: -0.42 }, 'NORTH');
  const { y } = parcel.position;
  // a thin light shows where it will land
  halo(to, '#ffb45c', 2.2, 0.28, [0.06, FLOOR + 0.62, 0.5]);
  return (clock) => { parcel.position.y = y + 0.98 + Math.sin(clock * 0.8) * 0.05; parcel.rotation.set(0.06, -0.42 + Math.sin(clock * 0.5) * 0.05, -0.09); };
}

/** Step 8. A sign with two arms: the way that the program took, and the one that it did not take. */
function sign(to: Object3D, { answer, notTaken }: Told): Moves {
  isle(to, 11);
  const post = put(to, new Group(), [0, FLOOR, 0.3]);
  solid(post, rod(0.07, 2.05, { fine: 14 }), paint(WOOD), [0, 0.98, 0]);
  solid(post, ball(0.12, 18), METAL.gold, [0, 2.08, 0]);
  const arm = (text: string, y: number, right: boolean, on: boolean) => {
    const high = on ? 0.32 : 0.23;
    const turns = put(post, new Group(), [0, y, 0.1]); // it turns around its post
    turns.rotation.y = right ? -0.2 : 0.16;
    const one = put(turns, new Group());
    const word = words(one, text, high, [0, 0, 0.082], { color: on ? '#221500' : '#aeb9e6', weight: 700 });
    const [w, h] = [word.wide + 0.5, high * 1.75];
    const shape = new Shape();
    ([[-w / 2, -h / 2], [w / 2 - 0.02, -h / 2], [w / 2 + h * 0.52, 0], [w / 2 - 0.02, h / 2], [-w / 2, h / 2]] as const).forEach(([x, z], i) => (i ? shape.lineTo(x, z) : shape.moveTo(x, z)));
    shape.closePath();
    const plate = new ExtrudeGeometry(shape, { depth: 0.09, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2 });
    solid(one, right ? plate : plate.rotateZ(Math.PI), on ? lamp('#ffc247', 0.85) : paint('#28336f'), [0, 0, -0.03]);
    one.position.x = (right ? 1 : -1) * (w / 2 - 0.42);
    if (on) halo(one, '#ffab3a', w * 1.7, 0.34, [0, 0, 0.1]);
  };
  arm(answer, 1.62, false, true);
  arm(notTaken, 1.0, true, false);
  return () => {};
}

/** Step 7. The list, and what stands beside Mia's name: nothing. */
function list(to: Object3D, { book }: Told): Moves {
  isle(to, 23);
  const paper = put(to, new Group(), [-0.12, 0.12, 0.05]);
  paper.rotation.set(-0.09, 0.1, 0.015);
  solid(paper, box(2.35, 2.42, 0.07, 0.07), paint('#fff6e2'));
  const row = (i: number) => 0.86 - i * 0.43;
  book.forEach(([name, town], i) => {
    words(paper, name, 0.24, [-0.96, row(i), 0.045], { color: '#26305e', from: 'left' });
    if (town) words(paper, town, 0.24, [0.1, row(i), 0.045], { color: '#26305e', from: 'left', weight: 600 });
    else solid(paper, brick(0.84, 0.012, 0.004), paint('#b9ab87'), [0.5, row(i) - 0.12, 0.04], false);
    solid(paper, brick(2.05, 0.008, 0.004), paint('#e6d9b8'), [0, row(i) - 0.215, 0.038], false);
  });
  // a large glass over the row of Mia. What is under it is larger
  const mia = book.findIndex(([name]) => name === 'Mia');
  const glass = put(paper, new Group(), [0.5, row(mia) - 0.1, 0.36]);
  glass.scale.setScalar(0.9);
  solid(glass, ring(0.66, 0.075, 48), METAL.gold);
  solid(glass, new CylinderGeometry(0.64, 0.64, 0.02, 48).rotateX(Math.PI / 2), lamp('#fffdf6', 0.62), [0, 0, -0.02], false);
  const grip = put(glass, new Group(), [0.7, -0.7, 0]);
  grip.rotation.z = Math.PI / 4;
  solid(grip, rod(0.075, 0.78, { top: 0.06, fine: 16 }), paint('#5a2f1c'), [0, -0.3, 0]);
  solid(grip, rod(0.085, 0.14, { fine: 16 }), METAL.gold, [0, 0.12, 0]);
  words(glass, 'Mia', 0.38, [0, 0.19, 0.02], { color: '#26305e' });
  solid(glass, box(0.8, 0.3, 0.01, 0.05), paint('#f1a33a'), [0, -0.2, 0.0], false);
  solid(glass, box(0.755, 0.255, 0.012, 0.04), lamp('#fffdf6', 0.62), [0, -0.2, 0.004], false);
  words(glass, 'empty', 0.2, [0, -0.2, 0.02], { color: '#a85a00', weight: 650 });
  const shine = solid(glass, new SphereGeometry(1.1, 32, 10, 0, Math.PI * 2, 0, 0.62).rotateX(Math.PI / 2).translate(0, 0, -0.84), new MeshStandardMaterial({ color: '#ffffff', roughness: 0.03, transparent: true, opacity: 0.09, depthWrite: false, envMapIntensity: 2 }), [0, 0, 0.03], false);
  shine.renderOrder = 3;
  halo(glass, '#ffb02e', 2.6, 0.24, [0, 0, 0.1]);
  return (clock) => { glass.position.z = 0.36 + Math.sin(clock * 0.7) * 0.03; };
}

/** Step 6. The list comes in from outside, and here the record ends. What stands on the board is what foottrace prints. */
function mail(to: Object3D, { mark }: Told): Moves {
  isle(to, 31);
  const one = letter(to, [0, 0.36, 0.35], 1.2, { open: true });
  one.rotation.set(-0.12, 0.2, -0.07);
  const page = put(one, new Group(), [0.02, 0.5, 0.0]);
  solid(page, box(1.06, 0.94, 0.03, 0.03), paint('#ffffff'));
  words(page, 'The list', 0.21, [0, 0.25, 0.025], { color: '#26305e' });
  // the front of the letter stands before the page
  solid(one, box(1.5, 0.98, 0.02, 0.06), paint('#fff4dc'), [0, -0.01, 0.052], false);
  for (const side of [-1, 1]) solid(one, brick(0.88, 0.014, 0.004), paint('#dcc89c'), [side * 0.37, 0.16, 0.064], false).rotation.z = side * 0.62;
  const says = board(to, mark.split(' — ').map((text) => ({ text, small: true, color: '#ffc247' })), [0, FLOOR - 0.02, 1.02], { high: 0.33, dark: true });
  says.rotation.x = -0.14;
  return (clock) => { one.position.y = 0.36 + Math.sin(clock * 0.8) * 0.035; };
}

/** Steps 5 to 2. The same app each time, as it was right after the step. */
function app(to: Object3D, { app: all, steps }: Told, step: number): Moves {
  isle(to, 40 + step * 7);
  const [now, before] = [all[step - 1]!, all[step - 2]!];
  const wrote = now.towns.filter(([, town], i) => town !== before.towns[i]![1]).map(([name]) => name);
  const one = appOf(to, now, { looks: 'Mia', wrote });
  one.position.set(0, 0.3, 0.1);
  one.rotation.set(-0.05, step % 2 ? 0.1 : -0.1, 0);
  const by = steps[step - 1]!.by!;
  if (step === 5 || step === 3) one.position.x = -0.24; // the name of the person stands beside it
  if (step === 5) {
    pointer(one, by, [SEND[0] + 0.24, SEND[1] - 0.02, 0.2], PERSON, 'right');
    const sent = letter(to, [1.42, 1.66, 0.9], 0.46);
    sent.rotation.set(0.1, -0.45, 0.24);
    return (clock) => { sent.position.y = 1.66 + Math.sin(clock * 0.9) * 0.04; };
  }
  if (step === 4) {
    one.position.x = 0.36;
    // the letters of two towns have just fallen out: Mia's hang in the air, and the others lie in the snow
    const falls = wrote.flatMap((name) => {
      const mine = name === 'Mia';
      const i = now.towns.findIndex(([other]) => other === name);
      const town = before.towns[i]![1];
      return [...town].map((letter_, n) => {
        const at: V = mine ? [0.5 + n * 0.3, rowAt(i) - 0.26 - ((n * 7) % 5) * 0.09, 0.66 + ((n * 3) % 4) * 0.1] : [0.1 + n * 0.27, FLOOR + 0.12, 1.02 + ((n * 2) % 3) * 0.08];
        const piece = words(to, letter_, mine ? 0.33 : 0.27, at, { color: mine ? '#ffdc94' : '#8a4300', weight: 800 });
        piece.rotation.set(mine ? 0.25 * (n % 2 ? 1 : -1) : -1.0, mine ? 0.35 * ((n % 3) - 1) : 0, 0.4 * ((n * 5) % 4) - 0.6);
        return { piece, y: at[1], n, much: mine ? 0.025 : 0 };
      });
    });
    const own = put(to, new Group());
    own.scale.setScalar(0.5);
    const robot = helperOf(own);
    const tag = put(to, new Group(), [-1.34, FLOOR + 0.2, 1.1]);
    const word = words(tag, by, 0.2, [0, 0, 0.045], { color: '#0d1838', weight: 700 });
    solid(tag, box(word.wide + 0.2, 0.32, 0.05, 0.09), lamp(AGENT, 0.7), [0, 0, 0], false);
    return (clock) => {
      robot({ x: -3.25, y: -0.5, z: 1.9, dx: 0, dy: 0, there: 1, looks: -0.8, lost: 0, t: 0 }, clock * 0.6);
      for (const { piece, y, n, much } of falls) piece.position.y = y + Math.sin(clock * 0.7 + n) * much;
    };
  }
  if (step === 3) pointer(one, by, [1.12, rowAt(now.towns.findIndex(([name]) => name === wrote[0])) + 0.01, 0.2], PERSON, 'right');
  if (step === 2) pointer(one, by, [LOCK[0] + 0.03, LOCK[1] - 0.13, 0.2], PERSON, 'left');
  return () => {};
}

export const SCENES: Readonly<Record<number, (to: Object3D, told: Told) => Moves>> = {
  9: sled, 8: sign, 7: list, 6: mail, 5: (to, told) => app(to, told, 5), 4: (to, told) => app(to, told, 4), 3: (to, told) => app(to, told, 3), 2: (to, told) => app(to, told, 2),
};
