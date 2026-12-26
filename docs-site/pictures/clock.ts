/** Runs in a browser: draws the clock that a reader can turn, the first picture of the film for a browser without 3D, and the card for links. */
import { Mesh, MeshStandardMaterial, NeutralToneMapping, PCFShadowMap, PerspectiveCamera, Scene, Sprite, Vector3, WebGLRenderer, type Object3D } from 'three';
import { clock, type Clock } from '../src/clock/scene/clock.ts';
import { GLASS } from '../src/clock/scene/dial.ts';
import type { Rooms } from '../src/clock/scene/eye.ts';
import { outside } from '../src/clock/scene/light.ts';
import { mirrored } from '../src/clock/scene/metal.ts';
import { open } from '../src/clock/scene/scene.ts';
import logo from '../public/logo.svg?raw';
import { CLOCK, PICTURE } from '../src/clock/plan.ts';
import { NOW, WORDS } from '../src/clock/script.ts';
import { told } from '../src/clock/steps.ts';
import { worldOf } from '../src/clock/worlds.ts';
import { AUTHOR } from '../src/site.ts';
import { picture, run } from './send.ts';

const { r: R, y: Y } = CLOCK;
const STEPS = Array.from({ length: NOW }, (_, i) => i + 1);
const flat = (wide: number, high: number) => { const canvas = Object.assign(document.createElement('canvas'), { width: wide, height: high }); return { canvas, pen: canvas.getContext('2d')! }; };

/** The clock alone, seen from the front and with nothing behind it. `size` is how many pixels the radius of its frame has. */
async function alone(size: number) {
  const canvas = document.createElement('canvas');
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  Object.assign(renderer, { toneMapping: NeutralToneMapping });
  Object.assign(renderer.shadowMap, { enabled: true, type: PCFShadowMap });
  const scene = new Scene();
  outside(scene, { fine: true })(worldOf(0), 0);
  scene.fog = null;
  const { side, up, down, hand, window } = PICTURE;
  const { act, parts }: Clock = clock(scene, told(), { fine: true });
  const room = mirrored(renderer);
  scene.traverse((one) => { if (one instanceof Mesh && one.material instanceof MeshStandardMaterial) one.material.envMap = room; });
  const camera = new PerspectiveCamera(8, 1, 1, 400);
  /** A part of the picture around the middle of the dial, in radii: to the sides, up and down. */
  const look = (side: number, up: number, down: number) => {
    renderer.setPixelRatio(1);
    renderer.setSize(Math.round(2 * side * size), Math.round((up + down) * size), false);
    const middle = new Vector3(0, Y + ((up - down) / 2) * R, 0);
    camera.aspect = (2 * side) / (up + down);
    camera.position.copy(middle).setZ(((up + down) * R) / 2 / Math.tan((camera.fov / 2) * (Math.PI / 180)));
    camera.lookAt(middle);
    camera.updateProjectionMatrix();
  };
  const draw = () => { renderer.render(scene, camera); renderer.render(scene, camera); };
  /** Leaves only one part of the clock in the picture. */
  const only = (part: Object3D) => {
    scene.traverse((one) => { if (one instanceof Mesh || one instanceof Sprite) one.visible = false; });
    part.traverse((one) => { one.visible = true; });
  };
  act(0, 0);
  parts.small.visible = parts.thin.visible = parts.snow.visible = false;
  for (const light of parts.lights) light.visible = false;

  // the clock without its hand and its pendulum, and without light in its marks
  look(side, up, down);
  parts.hands.visible = parts.pendulum.visible = false;
  for (const step of STEPS) parts.mark(step, 0);
  draw();
  // above and below, the tower goes into the night
  const { canvas: tower, pen: night } = flat(canvas.width, canvas.height);
  night.drawImage(canvas, 0, 0);
  const goes = night.createLinearGradient(0, 0, 0, canvas.height);
  for (const [at, much] of [[0, 0], [(up - 1.46) / (up + down), 1], [(up + 2.62) / (up + down), 1], [1, 0]] as const) goes.addColorStop(at, `rgb(0 0 0 / ${much})`);
  Object.assign(night, { globalCompositeOperation: 'destination-in', fillStyle: goes });
  night.fillRect(0, 0, canvas.width, canvas.height);
  await picture(tower, 'clock');
  // the same with light in all of them, but only the ring in which they are
  for (const step of STEPS) parts.mark(step, 1);
  draw();
  const { canvas: ring, pen } = flat(canvas.width, canvas.height);
  pen.arc(side * size, up * size, (GLASS.ring - 0.015) * size, 0, Math.PI * 2);
  pen.arc(side * size, up * size, (GLASS.from + 0.045) * size, 0, Math.PI * 2, true);
  pen.clip();
  pen.drawImage(canvas, 0, 0);
  await picture(ring, 'marks');
  // the pendulum, as large as the clock. What is behind the dial is left out
  only(parts.pendulum);
  draw();
  const { canvas: swings, pen: cut } = flat(canvas.width, canvas.height);
  cut.rect(0, (up + window.top - 0.12) * size, canvas.width, canvas.height);
  cut.clip();
  cut.drawImage(canvas, 0, 0);
  await picture(swings, 'pendulum');
  // the hand, in a picture that turns around its middle
  look(hand, hand, hand);
  only(parts.hands);
  parts.small.visible = parts.thin.visible = false;
  draw();
  await picture(canvas, 'hand');
}

/** The film at its beginning, with room for the words. */
function first(wide: number, high: number, rooms: Rooms) {
  const canvas = document.createElement('canvas');
  const film = open(canvas, told(), false);
  film.resize(wide, high, 1, rooms);
  film.draw(0, 3, [0, 0]);
  film.draw(0, 3, [0, 0]);
  return canvas;
}
const all = (x: number, y: number, wide: number, tall: number): Rooms => [{ x, y, wide, tall }, { x, y, wide, tall }, { x, y, wide, tall }];

run(async () => {
  await alone(380);
  await picture(first(1800, 1000, all(720, 20, 1060, 960)), 'wide');
  await picture(first(900, 1100, all(10, 30, 880, 1040)), 'tall');
  const { canvas, pen } = flat(1200, 630);
  pen.drawImage(first(1200, 630, all(500, 10, 690, 610)), 0, 0);
  const write = (text: string, x: number, y: number, font: string, colour: string) => { Object.assign(pen, { font, fillStyle: colour }); pen.fillText(text, x, y); };
  WORDS[0].title.split(/(?<=back) /).forEach((line, i) => write(line, 62, 250 + i * 90, '400 90px "Abril Fatface"', '#ffffff'));
  write('Time travel for your programs and apps', 66, 412, '500 25px Inter', '#d3daea');
  const sign = Object.assign(new Image(), { src: `data:image/svg+xml,${encodeURIComponent(logo.replace('<svg ', '<svg width="512" height="512" '))}` });
  await sign.decode();
  pen.drawImage(sign, 56, 48, 104, 104);
  write('foottrace', 172, 104, '400 37px "Abril Fatface"', '#ffffff');
  write(`by ${AUTHOR.name}`, 173, 138, '500 20px Inter', '#d3daea');
  await picture(canvas, 'card');
});
