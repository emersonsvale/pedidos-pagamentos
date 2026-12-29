import * as THREE from 'three';
import {
  beanBump,
  brushedSteel,
  coffeeTop,
  enamel,
  fractal,
  paper,
  softBumps,
  wood,
} from './textures';

/** Estúdio fotográfico: caixas de luz que aparecem como reflexo nas superfícies brilhantes. */
export function setUpLight(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const studio = new THREE.Scene();
  studio.background = new THREE.Color(0x3a322c);
  const panel = (w: number, h: number, power: number, x: number, y: number, z: number) => {
    const light = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(1, 0.95, 0.88).multiplyScalar(power),
        side: THREE.DoubleSide,
      }),
    );
    light.position.set(x, y, z);
    light.lookAt(0, 0, 0);
    studio.add(light);
  };
  panel(5, 6, 9, -6, 4, 4);
  panel(1.2, 7, 7, 7, 1, 2);
  panel(7, 4, 5, 0, 8, -1);
  panel(8, 2, 1.6, 0, -6, 3);
  const generator = new THREE.PMREMGenerator(renderer);
  scene.environment = generator.fromScene(studio, 0.02).texture;
  generator.dispose();
  studio.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    object.geometry.dispose();
    (object.material as THREE.Material).dispose();
  });
}

const smooth = (from: number, to: number, x: number) => {
  const t = Math.min(Math.max((x - from) / (to - from), 0), 1);
  return t * t * (3 - 2 * t);
};

/**
 * Grão torrado: casca irregular e mosqueada, sulco sinuoso e a película clara que sobra dentro
 * dele. A cor vai nos vértices porque acompanha a forma.
 */
export function beanGeometry(detail = 48): THREE.BufferGeometry {
  const geometry = new THREE.SphereGeometry(1, detail, detail);
  geometry.rotateZ(Math.PI / 2);
  const position = geometry.attributes.position!;
  const colors = new Float32Array(position.count * 3);
  const dark = new THREE.Color(0x1d0b05);
  const roast = new THREE.Color(0x4a2513);
  const light = new THREE.Color(0x71401f);
  const skin = new THREE.Color(0xb98a55);
  const color = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const path = y - 0.1 * Math.sin(x * 2.9) - 0.03 * Math.sin(x * 9);
    const face = smooth(0.05, 0.35, z) * smooth(1.02, 0.8, Math.abs(x));
    const groove = Math.exp(-((path / 0.085) ** 2)) * face;
    const shoulder = Math.exp(-(((Math.abs(path) - 0.24) / 0.13) ** 2)) * face;
    const lumps = fractal(x * 2 + 5, y * 2 + z + 5, 64, 3, 7) - 0.5;
    const depth = z > 0 ? z * 0.36 + shoulder * 0.05 - groove * 0.24 : z * 0.6;
    const swell = 1 + lumps * 0.09;
    position.setXYZ(i, x * swell, y * 0.7 * swell, depth * swell);

    const mottle = fractal(x * 3 + 9, y * 9 + z * 6 + 20, 128, 5, 13);
    color.copy(roast).lerp(light, smooth(0.45, 0.85, mottle) * 0.4);
    color.lerp(dark, smooth(0.52, 0.25, mottle) * 0.35 + Math.min(shoulder * 0.12, 0.12));
    color.lerp(dark, Math.min(Math.exp(-((path / 0.12) ** 2)) * face, 1) * 0.85);
    color.lerp(skin, Math.exp(-((path / 0.028) ** 2)) * face * (0.35 + mottle * 0.7));
    colors.set([color.r, color.g, color.b], i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export const beanMaterial = () =>
  new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.58,
    bumpMap: beanBump(),
    bumpScale: 1.6,
    // Óleo da torra: um brilho fino por cima da casca áspera.
    clearcoat: 0.35,
    clearcoatRoughness: 0.42,
  });

/** Fruto maduro do café, com a coroa na ponta e a pele que vai do vermelho ao vinho. */
export function cherryGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.SphereGeometry(0.8, 40, 40);
  const position = geometry.attributes.position!;
  const colors = new Float32Array(position.count * 3);
  const red = new THREE.Color(0xb3101f);
  const wine = new THREE.Color(0x4a0613);
  const orange = new THREE.Color(0xd9481c);
  const crown = new THREE.Color(0x3a1d10);
  const color = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const around = Math.hypot(x, z);
    const dent = y > 0 ? Math.exp(-((around / 0.12) ** 2)) * 0.12 : 0;
    const rim = y > 0 ? Math.exp(-(((around - 0.17) / 0.05) ** 2)) * 0.035 : 0;
    const swell = 1 + (fractal(x * 2 + 4, z * 2 + y + 4, 64, 3, 23) - 0.5) * 0.07;
    position.setXYZ(i, x * swell, y * 1.12 * swell - dent + rim, z * swell);
    const patch = fractal(x * 2 + 8, z * 2 + y * 2 + 8, 64, 4, 27);
    color.copy(red).lerp(wine, smooth(0.5, 0.78, patch) * 0.75);
    color.lerp(orange, smooth(0.42, 0.2, patch) * 0.6);
    if (y > 0) color.lerp(crown, smooth(0.2, 0.1, around));
    colors.set([color.r, color.g, color.b], i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export const cherryMaterial = () =>
  new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.42,
    bumpMap: softBumps(24, 5),
    bumpScale: 0.35,
    clearcoat: 0.55,
    clearcoatRoughness: 0.22,
  });

function mesh(geometry: THREE.BufferGeometry, material: THREE.Material, y = 0, x = 0, z = 0) {
  const result = new THREE.Mesh(geometry, material);
  result.position.set(x, y, z);
  result.castShadow = result.receiveShadow = true;
  return result;
}

const lathe = (points: [number, number][]) =>
  new THREE.LatheGeometry(
    points.map(([x, y]) => new THREE.Vector2(x, y)),
    96,
  );

/** Curva suave entre os pontos: cantos vivos denunciam objeto de computador. */
const smoothLathe = (points: [number, number][]) =>
  new THREE.LatheGeometry(
    new THREE.SplineCurve(points.map(([x, y]) => new THREE.Vector2(x, y))).getPoints(90),
    96,
  );

export function mug() {
  const group = new THREE.Group();
  const glaze = new THREE.MeshPhysicalMaterial({
    map: enamel([0.62, 0.035, 0.09], [0.12, 0.02, 0.03]),
    roughness: 0.38,
    bumpMap: softBumps(5, 12),
    bumpScale: 0.7,
    clearcoat: 1,
    clearcoatRoughness: 0.07,
  });
  const inside = new THREE.MeshPhysicalMaterial({
    map: enamel([0.9, 0.86, 0.79], [0.35, 0.28, 0.24]),
    roughness: 0.4,
    clearcoat: 1,
    clearcoatRoughness: 0.1,
    side: THREE.BackSide,
  });
  const outer = smoothLathe([
    [0.0, -0.76],
    [0.55, -0.76],
    [0.7, -0.74],
    [0.77, -0.64],
    [0.79, -0.3],
    [0.8, 0.2],
    [0.81, 0.74],
  ]);
  group.add(mesh(outer, glaze));
  const inner = smoothLathe([
    [0.0, -0.66],
    [0.6, -0.66],
    [0.72, -0.56],
    [0.75, 0.0],
    [0.775, 0.74],
  ]);
  // A normal da parede interna aponta para fora do torno; BackSide mostra o lado de dentro.
  group.add(mesh(inner, inside));

  const steel = new THREE.MeshPhysicalMaterial({
    color: 0x14100f,
    roughness: 0.3,
    metalness: 0.4,
    clearcoat: 0.8,
    clearcoatRoughness: 0.15,
  });
  const rim = mesh(new THREE.TorusGeometry(0.795, 0.026, 16, 96), steel, 0.75);
  rim.rotation.x = Math.PI / 2;
  group.add(rim);

  const coffee = mesh(
    new THREE.CircleGeometry(0.745, 72),
    // Sem reflexo do estúdio: visto quase de lado, ele deixaria o café com cara de leite.
    new THREE.MeshLambertMaterial({ map: coffeeTop() }),
    0.5,
  );
  coffee.name = 'level';
  coffee.rotation.x = -Math.PI / 2;
  group.add(coffee);

  const curve = new THREE.CatmullRomCurve3(
    [
      [0.74, 0.49],
      [0.95, 0.53],
      [1.17, 0.4],
      [1.23, 0.1],
      [1.13, -0.24],
      [0.92, -0.42],
      [0.72, -0.44],
    ].map(([x, y]) => new THREE.Vector3(x, y, 0)),
  );
  const handle = new THREE.TubeGeometry(curve, 60, 0.075, 18);
  handle.scale(1, 1, 1.55);
  group.add(mesh(handle, glaze));
  return group;
}

export function dripper() {
  const group = new THREE.Group();
  const ceramic = new THREE.MeshPhysicalMaterial({
    color: 0xe9e2d8,
    roughness: 0.42,
    bumpMap: softBumps(4, 31),
    bumpScale: 0.9,
    clearcoat: 1,
    clearcoatRoughness: 0.09,
    side: THREE.DoubleSide,
  });
  const cone = smoothLathe([
    [0.2, -0.5],
    [0.3, -0.48],
    [0.46, -0.24],
    [0.74, 0.24],
    [1.0, 0.68],
    [1.035, 0.75],
    [1.0, 0.775],
    [0.95, 0.72],
    [0.66, 0.22],
    [0.22, -0.42],
  ]);
  group.add(mesh(cone, ceramic));
  const saucer = smoothLathe([
    [0.2, -0.47],
    [0.6, -0.47],
    [0.78, -0.45],
    [0.82, -0.5],
    [0.78, -0.555],
    [0.5, -0.55],
    [0.36, -0.6],
    [0.35, -0.7],
    [0.27, -0.7],
    [0.2, -0.6],
  ]);
  group.add(mesh(saucer, ceramic));
  const curve = new THREE.CatmullRomCurve3(
    [
      [0.68, 0.26],
      [0.98, 0.32],
      [1.17, 0.18],
      [1.14, -0.1],
      [0.92, -0.27],
      [0.4, -0.16],
    ].map(([x, y]) => new THREE.Vector3(x, y, 0)),
  );
  const handle = new THREE.TubeGeometry(curve, 50, 0.07, 16);
  handle.scale(1, 1, 1.5);
  group.add(mesh(handle, ceramic));

  // Filtro de papel: cone ondulado e com a borda irregular.
  const filter = new THREE.CylinderGeometry(0.98, 0.14, 1.3, 120, 24, true);
  const position = filter.attributes.position!;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const z = position.getZ(i);
    const height = (position.getY(i) + 0.65) / 1.3;
    const angle = Math.atan2(z, x);
    const wave =
      1 +
      Math.sin(angle * 5 + 1) * 0.012 * height +
      (fractal(x * 3 + 6, z * 3 + 6, 64, 3) - 0.5) * 0.05 * height;
    position.setXYZ(
      i,
      x * wave,
      position.getY(i) + Math.sin(angle * 3) * 0.025 * height ** 4,
      z * wave,
    );
  }
  filter.computeVertexNormals();
  group.add(
    mesh(
      filter,
      new THREE.MeshStandardMaterial({
        map: paper(),
        roughness: 0.95,
        bumpMap: softBumps(32, 14),
        bumpScale: 0.8,
        side: THREE.DoubleSide,
      }),
      0.3,
    ),
  );

  // Pó molhado: superfície granulada e funda no centro.
  const grounds = new THREE.RingGeometry(0.001, 0.74, 110, 34);
  const surface = grounds.attributes.position!;
  for (let i = 0; i < surface.count; i++) {
    const x = surface.getX(i);
    const y = surface.getY(i);
    const grain = fractal(x * 16 + 20, y * 16 + 20, 512, 3, 50);
    surface.setZ(i, grain * 0.08 - 0.12 * (1 - Math.hypot(x, y) / 0.74));
  }
  grounds.computeVertexNormals();
  const powder = mesh(
    grounds,
    new THREE.MeshStandardMaterial({
      color: 0x241009,
      roughness: 0.9,
      bumpMap: softBumps(40, 3),
      bumpScale: 2,
    }),
    0.6,
  );
  powder.rotation.x = -Math.PI / 2;
  group.add(powder);
  return group;
}

export function grinder() {
  const group = new THREE.Group();
  const brushed = brushedSteel();
  const steel = new THREE.MeshPhysicalMaterial({
    color: 0xc9c6c0,
    metalness: 1,
    roughness: 0.5,
    roughnessMap: brushed,
    bumpMap: brushed,
    bumpScale: 0.25,
  });
  const walnut = new THREE.MeshPhysicalMaterial({
    map: wood(),
    roughness: 0.55,
    bumpMap: softBumps(30, 6),
    bumpScale: 0.4,
    clearcoat: 0.35,
    clearcoatRoughness: 0.35,
  });
  const chamfer = (r: number, bottom: number, top: number, edge = 0.03): [number, number][] => [
    [0, bottom],
    [r - edge, bottom],
    [r, bottom + edge],
    [r, top - edge],
    [r - edge, top],
    [0, top],
  ];
  group.add(mesh(lathe(chamfer(0.45, -0.42, 0.66)), steel));
  group.add(mesh(lathe(chamfer(0.485, -0.16, 0.32, 0.05)), walnut));
  group.add(mesh(lathe(chamfer(0.43, -1.04, -0.44, 0.05)), walnut));
  group.add(mesh(lathe(chamfer(0.46, -0.46, -0.4, 0.015)), steel));
  group.add(mesh(lathe(chamfer(0.475, 0.64, 0.74, 0.03)), steel));

  const crank = new THREE.Group();
  crank.name = 'crank';
  crank.position.y = 0.84;
  crank.add(mesh(lathe(chamfer(0.1, -0.12, 0.13, 0.03)), steel));
  const outline = new THREE.Shape();
  outline.absarc(0, 0, 0.1, Math.PI / 2, (Math.PI * 3) / 2);
  outline.absarc(0.92, 0, 0.065, -Math.PI / 2, Math.PI / 2);
  outline.closePath();
  const arm = new THREE.ExtrudeGeometry(outline, {
    depth: 0.035,
    bevelSize: 0.012,
    bevelThickness: 0.012,
    bevelSegments: 4,
    curveSegments: 24,
  });
  arm.rotateX(-Math.PI / 2);
  crank.add(mesh(arm, steel));
  crank.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.16, 20), steel, 0.1, 0.92));
  const knob = smoothLathe([
    [0, 0.0],
    [0.09, 0.01],
    [0.13, 0.12],
    [0.165, 0.27],
    [0.12, 0.39],
    [0, 0.42],
  ]);
  crank.add(mesh(knob, walnut, 0.13, 0.92));
  group.add(crank);
  return group;
}
