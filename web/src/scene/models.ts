import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const ESPRESSO = 0x2a130c;
const CHERRY = 0xd4183f;
const YELLOW = 0xffc21a;
const LEAF = 0x0f6b4a;
const WHITE = 0xfff7f0;
const STEEL = 0xb9bec4;

export function setUpLight(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
  const generator = new THREE.PMREMGenerator(renderer);
  scene.environment = generator.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.75;
  generator.dispose();
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
  sun.position.set(-3, 5, 4);
  scene.add(sun);
}

/** Grão de café: uma esfera achatada com o sulco em S marcado na face plana. */
export function beanGeometry(detail = 36): THREE.BufferGeometry {
  const geometry = new THREE.SphereGeometry(1, detail, detail);
  const position = geometry.attributes.position!;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const groove = Math.exp(-(((y - 0.13 * Math.sin(x * 2.6)) / 0.11) ** 2));
    const face = z > 0 ? 0.36 * z - 0.24 * groove * Math.sqrt(z) : 0.62 * z;
    position.setXYZ(i, x, y * 0.72, face);
  }
  geometry.computeVertexNormals();
  return geometry;
}

const material = (color: number, roughness = 0.45, metalness = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });

function mesh(geometry: THREE.BufferGeometry, mat: THREE.Material, y = 0, x = 0, z = 0) {
  const result = new THREE.Mesh(geometry, mat);
  result.position.set(x, y, z);
  return result;
}

const lathe = (points: [number, number][]) =>
  new THREE.LatheGeometry(
    points.map(([x, y]) => new THREE.Vector2(x, y)),
    56,
  );

function pouch(color: number, label: number, scale = 1) {
  const group = new THREE.Group();
  const geometry = new THREE.BoxGeometry(1.35, 1.9, 0.75, 14, 18, 8);
  const position = geometry.attributes.position!;
  for (let i = 0; i < position.count; i++) {
    const height = (position.getY(i) + 0.95) / 1.9;
    // Afina até virar o lacre no topo e estufa no meio, como um pacote cheio.
    const depth = height > 0.8 ? Math.max(0.06, 1 - (height - 0.8) * 5) : 1;
    const bulge = 1 + 0.16 * Math.sin(Math.min(height / 0.8, 1) * Math.PI);
    position.setZ(i, position.getZ(i) * depth * bulge);
  }
  geometry.computeVertexNormals();
  group.add(mesh(geometry, material(color, 0.38)));
  group.add(mesh(new THREE.BoxGeometry(0.9, 0.72, 0.9), material(label, 0.6), -0.1));
  for (const side of [1, -1]) {
    const bean = mesh(beanGeometry(20), material(ESPRESSO, 0.35), -0.1, 0, 0.47 * side);
    bean.scale.setScalar(0.24);
    bean.rotation.set(0, side > 0 ? 0 : Math.PI, 0.6);
    group.add(bean);
  }
  group.scale.setScalar(scale);
  return group;
}

export function mug() {
  const group = new THREE.Group();
  const wall = lathe([
    [0, -0.75],
    [0.72, -0.75],
    [0.8, -0.68],
    [0.82, 0.72],
    [0.79, 0.76],
    [0.74, 0.72],
    [0.72, -0.6],
    [0, -0.62],
  ]);
  group.add(mesh(wall, material(CHERRY, 0.22)));
  const rim = mesh(new THREE.TorusGeometry(0.8, 0.035, 12, 56), material(ESPRESSO, 0.3), 0.75);
  rim.rotation.x = Math.PI / 2;
  group.add(rim);
  const coffee = mesh(new THREE.CircleGeometry(0.735, 48), material(ESPRESSO, 0.12), 0.5);
  coffee.name = 'level';
  coffee.rotation.x = -Math.PI / 2;
  group.add(coffee);
  const handle = new THREE.TorusGeometry(0.4, 0.1, 16, 40, Math.PI);
  const grip = mesh(handle, material(CHERRY, 0.22), 0, 0.78);
  grip.rotation.z = -Math.PI / 2;
  group.add(grip);
  return group;
}

export function dripper() {
  const group = new THREE.Group();
  const cone = lathe([
    [0.2, -0.45],
    [0.28, -0.45],
    [1.02, 0.72],
    [1.0, 0.77],
    [0.94, 0.72],
    [0.2, -0.4],
  ]);
  group.add(mesh(cone, material(WHITE, 0.18)));
  group.add(mesh(new THREE.CylinderGeometry(0.72, 0.76, 0.1, 56), material(WHITE, 0.18), -0.5));
  group.add(mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.18, 40), material(WHITE, 0.18), -0.63));
  const paper = lathe([
    [0.12, -0.3],
    [0.9, 0.98],
  ]);
  const filter = material(0xe9d3b0, 0.9);
  filter.side = THREE.DoubleSide;
  group.add(mesh(paper, filter));
  const grounds = mesh(new THREE.CircleGeometry(0.72, 48), material(ESPRESSO, 0.95), 0.62);
  grounds.rotation.x = -Math.PI / 2;
  group.add(grounds);
  const grip = mesh(new THREE.TorusGeometry(0.28, 0.075, 14, 32), material(WHITE, 0.18), 0, 0.82);
  group.add(grip);
  return group;
}

export function grinder() {
  const group = new THREE.Group();
  const steel = material(STEEL, 0.22, 0.9);
  group.add(mesh(new THREE.CylinderGeometry(0.46, 0.46, 1.1, 48), steel, 0.12));
  group.add(mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.42, 48), material(LEAF, 0.4), 0.1));
  group.add(
    mesh(new THREE.CylinderGeometry(0.43, 0.38, 0.62, 48), material(ESPRESSO, 0.35), -0.72),
  );
  group.add(mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.08, 48), steel, 0.7));
  const crank = new THREE.Group();
  crank.name = 'crank';
  crank.position.y = 0.86;
  const arm = mesh(new THREE.BoxGeometry(1.05, 0.07, 0.17), steel, 0, 0.42);
  crank.add(mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.24, 24), steel), arm);
  crank.add(mesh(new THREE.SphereGeometry(0.17, 28, 28), material(CHERRY, 0.3), 0.2, 0.9));
  group.add(crank);
  return group;
}

function tastingKit() {
  const group = new THREE.Group();
  const colors: [number, number][] = [
    [CHERRY, YELLOW],
    [LEAF, WHITE],
    [ESPRESSO, YELLOW],
    [YELLOW, CHERRY],
  ];
  colors.forEach(([body, label], index) => {
    const small = pouch(body, label, 0.56);
    small.position.set(
      (index % 2) * 0.86 - 0.43,
      index < 2 ? 0.1 : -0.12,
      index < 2 ? -0.34 : 0.34,
    );
    group.add(small);
  });
  group.add(mesh(new THREE.BoxGeometry(1.9, 0.5, 1.4), material(0xd9a066, 0.85), -0.62));
  group.scale.setScalar(1.06);
  return group;
}

function scale() {
  const group = new THREE.Group();
  group.add(mesh(new THREE.BoxGeometry(1.9, 0.24, 1.6), material(ESPRESSO, 0.35), -0.6));
  group.add(
    mesh(new THREE.BoxGeometry(1.8, 0.05, 1.12), material(STEEL, 0.25, 0.8), -0.45, 0, -0.18),
  );
  const screen = material(0x000000, 0.2);
  screen.emissive.set(YELLOW);
  screen.emissiveIntensity = 0.9;
  group.add(mesh(new THREE.BoxGeometry(0.8, 0.02, 0.22), screen, -0.47, 0, 0.6));
  const cup = mug();
  cup.scale.setScalar(0.6);
  cup.position.set(0, 0.03, -0.18);
  group.add(cup);
  return group;
}

function plainBean() {
  const group = new THREE.Group();
  group.add(mesh(beanGeometry(), material(0x4a2415, 0.35)));
  return group;
}

const BY_SKU: Record<string, () => THREE.Group> = {
  'CAFE-250': () => pouch(CHERRY, YELLOW),
  'CANECA-01': mug,
  'FILTRO-V60': dripper,
  'MOEDOR-M': grinder,
  'KIT-DEGUSTA': tastingKit,
  'BALANCA-T': scale,
};

/** Produto cadastrado no admin não tem modelo próprio e aparece como um grão. */
export const modelFor = (sku: string) => (BY_SKU[sku] ?? plainBean)();
