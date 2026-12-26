/** Runs in a browser: draws the street of the detective, with the snow and the prints of the film, and the lens that a reader pulls over it. */
import {
  AmbientLight, BoxGeometry, BufferGeometry, Color, ConeGeometry, CylinderGeometry, DirectionalLight, DoubleSide, Group, LatheGeometry, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshPhysicalMaterial, MeshStandardMaterial, NeutralToneMapping,
  PCFShadowMap, PerspectiveCamera, PlaneGeometry, PMREMGenerator, Points, PointsMaterial, Scene, SpotLight, TorusGeometry, Vector2, Vector3, WebGLRenderer, type Object3D,
} from 'three';
import { FIGURE, LANTERN, PRINTS, VIEWS, cameraOf, type View } from '../src/detective/plan.ts';
import { ball, halo, pill, put, rod, softly, solid } from '../src/film/look.ts';
import { rng } from '../src/film/math.ts';
import { high } from '../src/snow/plan.ts';
import { ground, prints } from '../src/snow/scene/snow.ts';
import { shine } from '../src/snow/scene/shine.ts';
import { NIGHT, lit } from '../src/snow/story.ts';
import { GREEN, NOIR, developed } from './looks.ts';
import { picture, run } from './send.ts';

const grey = (color: string, glow = 0.06) => new MeshLambertMaterial({ color, emissive: color, emissiveIntensity: glow });

/** Somebody with a hat and a long coat, who looks down at the tracks. */
function detective(to: Object3D, { x, z, turn }: typeof FIGURE) {
  const all = put(to, new Group(), [x, high(x, z), z]);
  all.rotation.y = turn;
  all.scale.setScalar(1.32);
  const [coat, dark, skin, band] = [grey('#3b3e45'), grey('#17181c'), grey('#b9bcc4'), grey('#e4e6eb')];
  for (const side of [-0.17, 0.17]) solid(all, ball(0.17, 18), dark, [side, 0.1, 0.1]).scale.set(0.9, 0.7, 1.6);
  for (const side of [-0.16, 0.16]) solid(all, pill(0.12, 0.4), dark, [side, 0.42, 0]);
  solid(all, new CylinderGeometry(0.3, 0.52, 1.25, 32), coat, [0, 1.05, 0]).scale.z = 0.8;
  solid(all, ball(0.35, 28), coat, [0, 1.66, 0]).scale.set(1.12, 0.62, 0.82);
  solid(all, new TorusGeometry(0.335, 0.045, 10, 40).rotateX(Math.PI / 2), dark, [0, 1.18, 0]).scale.set(1.06, 1, 0.86);
  // the collar is up
  const collar = solid(all, new CylinderGeometry(0.31, 0.2, 0.3, 28, 1, true, Math.PI * 0.12, Math.PI * 1.76), new MeshLambertMaterial({ color: '#4a4e57', side: DoubleSide }), [0, 1.93, 0]);
  collar.rotation.x = -0.08;
  const head = put(all, new Group(), [0, 2.16, 0.05]);
  head.rotation.x = 0.36;
  solid(head, ball(0.235, 28), skin).scale.set(0.92, 1.08, 1);
  solid(head, ball(0.05, 12), skin, [0, -0.02, 0.24]);
  // a hat with a wide brim, a little down over the eyes
  const brim = solid(head, new CylinderGeometry(0.46, 0.46, 0.035, 48), dark, [0, 0.13, 0.03]);
  brim.scale.z = 1.08;
  solid(head, new LatheGeometry([[0, 0.3], [0.1, 0.31], [0.2, 0.36], [0.245, 0.33], [0.262, 0.2], [0.275, 0]].map(([r, y]) => new Vector2(r, y)).reverse(), 40), dark, [0, 0.13, 0.01]);
  solid(head, new CylinderGeometry(0.281, 0.284, 0.075, 40), band, [0, 0.18, 0.01]);
  // one arm holds the lens over the snow
  const arm = put(all, new Group(), [0.4, 1.66, 0.04]);
  solid(arm, pill(0.115, 0.5), coat, [0.1, -0.24, 0.16]).rotation.set(-0.75, 0, 0.42);
  solid(arm, pill(0.1, 0.42), coat, [0.24, -0.5, 0.5]).rotation.set(-1.25, 0, 0.18);
  solid(arm, ball(0.105, 16), skin, [0.29, -0.6, 0.78]);
  const lens = put(arm, new Group(), [0.33, -0.62, 1.12]);
  lens.rotation.set(1.15, 0, -0.1);
  solid(lens, new TorusGeometry(0.2, 0.026, 12, 40), band);
  solid(lens, rod(0.026, 0.3), dark, [0, -0.34, 0]);
  solid(all, pill(0.115, 0.72), coat, [-0.42, 1.3, 0.02]).rotation.z = -0.16;
}
/** A lamp in the street, and its light in the air. */
function lantern(to: Scene, { x, z, on }: typeof LANTERN) {
  const low = high(x, z);
  const all = put(to, new Group(), [x, low, z]);
  const iron = grey('#1b1c20');
  solid(all, rod(0.085, 7.2, { fine: 14 }), iron, [0, 3.6, 0]);
  solid(all, rod(0.17, 0.7, { top: 0.1, fine: 14 }), iron, [0, 0.3, 0]);
  solid(all, new CylinderGeometry(0.42, 0.26, 0.62, 6), new MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), [0, 7.3, 0], false);
  solid(all, new ConeGeometry(0.6, 0.42, 6), iron, [0, 7.8, 0]);
  halo(all, '#cfd8ea', 5.4, 0.75, [0, 7.3, 0.2]);
  const light = new SpotLight('#ffffff', 235, 34, 0.56, 0.75, 1.75);
  light.position.set(x, low + 7.2, z);
  light.target.position.set(on[0], 0, on[1]);
  light.castShadow = true;
  light.shadow.mapSize.set(2048, 2048);
  light.shadow.radius = 3;
  light.shadow.normalBias = 0.04;
  to.add(light, light.target);
}

/** Snow falls slowly. */
function flakes(to: Scene) {
  const next = rng(11);
  const shape = new BufferGeometry().setFromPoints(Array.from({ length: 420 }, () => new Vector3((next() - 0.5) * 26, 0.4 + next() * 11, 9 - next() * 22)));
  to.add(new Points(shape, new PointsMaterial({ map: softly(), size: 0.21, color: '#ffffff', transparent: true, opacity: 0.75, depthWrite: false, fog: false })));
}

/** The street, twice for each window: as it is, and with the light in the prints that led to the answer. */
async function street(renderer: WebGLRenderer) {
  const scene = new Scene();
  scene.background = new Color('#030304');
  ground(scene);
  const set = prints(scene, PRINTS, GREEN);
  detective(scene, FIGURE);
  lantern(scene, LANTERN);
  flakes(scene);
  shine(scene)(0, NOIR);
  for (const [name, view] of Object.entries<View>(VIEWS)) {
    const camera = cameraOf(view);
    renderer.setSize(...view.size, false);
    for (const step of ['dark', 'seen']) {
      NIGHT.forEach((track, i) => set(i, 1, step === 'seen' && lit(track) ? 1 : 0));
      renderer.render(scene, camera);
      renderer.render(scene, camera); // the first time, a new shape may still miss its shadow
      await picture(developed(renderer.domElement), `${name}-${step}`);
    }
  }
}

/** The lens alone, with nothing behind it. Its glass is a hole: the page lays the other picture into it. */
async function lens(renderer: WebGLRenderer) {
  const scene = new Scene();
  const room = new Scene();
  room.background = new Color('#101114');
  const lamp = (much: number, w: number, h: number, x: number, y: number, z: number) => { const one = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color('#ffffff').multiplyScalar(much), side: DoubleSide })); one.position.set(x, y, z); one.lookAt(0, 0, 0); room.add(one); };
  lamp(8, 5, 5, -7, 6, 6); lamp(9, 0.8, 9, 2, 3, 10); lamp(2.4, 12, 3, 0, -6, 8); lamp(4, 4, 8, 9, 2, 3);
  for (const x of [-4, 4.6]) { const bar = new Mesh(new BoxGeometry(1.4, 14, 0.4), new MeshBasicMaterial({ color: '#000000' })); bar.position.set(x, 0, 9.4); room.add(bar); }
  scene.environment = new PMREMGenerator(renderer).fromScene(room, 0.02, 0.1, 60).texture;
  const [steel, black] = [new MeshStandardMaterial({ color: '#d5d9e0', metalness: 1, roughness: 0.16 }), new MeshPhysicalMaterial({ color: '#0b0b0d', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12 })];
  const all = put(scene, new Group());
  solid(all, new TorusGeometry(1.03, 0.075, 28, 160), steel);
  solid(all, new TorusGeometry(0.985, 0.035, 20, 160), black, [0, 0, 0.05]);
  const grip = put(all, new Group());
  grip.rotation.z = Math.PI / 4;
  solid(grip, new CylinderGeometry(0.075, 0.075, 0.26, 32), steel, [0, -1.2, 0]);
  solid(grip, new LatheGeometry([[0.0, 0], [0.13, 0.02], [0.16, 0.1], [0.13, 0.35], [0.12, 0.7], [0.14, 0.95], [0.1, 1.06], [0.1, 1.08]].map(([r, y]) => new Vector2(r, y)), 48), black, [0, -2.36, 0]);
  solid(grip, new TorusGeometry(0.105, 0.03, 14, 48).rotateX(Math.PI / 2), steel, [0, -1.3, 0]);
  const sun = new DirectionalLight('#ffffff', 2.4);
  sun.position.set(-4, 6, 8);
  scene.add(sun, new AmbientLight('#ffffff', 0.4));
  const [from, to] = [-1.15, 1.85];
  const camera = new PerspectiveCamera(10, 1, 1, 200);
  camera.position.set((from + to) / 2, -(from + to) / 2, (to - from) / 2 / Math.tan((5 * Math.PI) / 180));
  renderer.setSize(720, 720, false);
  renderer.setClearColor('#000000', 0);
  renderer.render(scene, camera);
  renderer.render(scene, camera);
  await picture(renderer.domElement, 'lens');
}

run(async () => {
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas'), alpha: true, antialias: true, preserveDrawingBuffer: true });
  Object.assign(renderer, { toneMapping: NeutralToneMapping });
  Object.assign(renderer.shadowMap, { enabled: true, type: PCFShadowMap });
  renderer.setPixelRatio(1);
  await street(renderer);
  await lens(renderer);
});
