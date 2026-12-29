import * as THREE from 'three';
import { beanGeometry, dripper, grinder, mug, setUpLight } from './models';
import { animateWhileVisible } from './motion';

const GRINDER_Y = 0;
const DRIPPER_Y = -7;
const MUG_Y = -13.4;
const COLORS = ['#ffc21a', '#c8143a', '#22110c'].map((c) => new THREE.Color(c));

const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1);
const smooth = (from: number, to: number, x: number) => {
  const t = clamp01((x - from) / (to - from));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Partículas que caem em ciclo de uma altura a outra. */
function falling(
  geometry: THREE.BufferGeometry,
  color: number,
  options: { count: number; from: number; to: number; spread: number; size: number; pace: number },
) {
  const { count, from, to, spread, size, pace } = options;
  const mesh = new THREE.InstancedMesh(
    geometry,
    new THREE.MeshStandardMaterial({ color, roughness: 0.4 }),
    count,
  );
  mesh.frustumCulled = false;
  const seeds = Array.from({ length: count }, (_, i) => ({
    offset: i / count,
    angle: Math.random() * Math.PI * 2,
    radius: Math.sqrt(Math.random()) * spread,
    spin: Math.random() * 6,
    size: size * (0.7 + Math.random() * 0.6),
  }));
  const dummy = new THREE.Object3D();
  return {
    mesh,
    /** `amount` de 0 a 1 controla quantas partículas aparecem. */
    update(time: number, amount: number) {
      seeds.forEach((seed, i) => {
        const t = (seed.offset + time * pace) % 1;
        // Afunila na chegada, para cair dentro da peça de baixo.
        const radius = seed.radius * (1 - t * 0.75);
        dummy.position.set(
          Math.cos(seed.angle) * radius,
          mix(from, to, t * t * 0.6 + t * 0.4),
          Math.sin(seed.angle) * radius,
        );
        dummy.rotation.set(time * 3 + seed.spin, seed.spin, time * 2);
        dummy.scale.setScalar(seed.offset < amount ? seed.size : 0);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

export function startRitual(canvas: HTMLCanvasElement, section: HTMLElement) {
  const stage = canvas.parentElement!;
  const steps = [...stage.querySelectorAll<HTMLElement>('li')];
  const words = steps.map((step) => step.querySelector('h2')!);

  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  const scene = new THREE.Scene();
  setUpLight(renderer, scene);
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 60);

  const mill = grinder();
  mill.scale.setScalar(1.35);
  mill.position.y = GRINDER_Y;
  const crank = mill.getObjectByName('crank')!;
  const cone = dripper();
  cone.scale.setScalar(1.45);
  cone.position.y = DRIPPER_Y;
  const cup = mug();
  cup.scale.setScalar(1.75);
  cup.position.y = MUG_Y;
  const coffee = cup.getObjectByName('level')!;

  const beans = falling(beanGeometry(18), 0x6b3520, {
    count: 34,
    from: 6.5,
    to: GRINDER_Y + 1,
    spread: 2.6,
    size: 0.23,
    pace: 0.42,
  });
  const grounds = falling(new THREE.IcosahedronGeometry(1, 0), 0x3b1a0f, {
    count: 260,
    from: GRINDER_Y - 1.3,
    to: DRIPPER_Y + 0.95,
    spread: 0.5,
    size: 0.045,
    pace: 0.7,
  });
  const stream = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.045, 1, 20),
    new THREE.MeshStandardMaterial({ color: 0x4a2214, roughness: 0.1 }),
  );
  scene.add(mill, cone, cup, beans.mesh, grounds.mesh, stream);

  const resize = () => {
    const { clientWidth: width, clientHeight: height } = stage;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };
  resize();
  const resizer = new ResizeObserver(resize);
  resizer.observe(stage);

  const pointer = { x: 0, y: 0 };
  const move = (event: PointerEvent) => {
    pointer.x = event.clientX / innerWidth - 0.5;
    pointer.y = event.clientY / innerHeight - 0.5;
  };
  addEventListener('pointermove', move, { passive: true });

  const background = new THREE.Color();
  let progress = 0;
  let sway = 0;
  let nod = 0;

  const draw = (dt: number, time: number) => {
    const box = section.getBoundingClientRect();
    const target = clamp01(-box.top / (box.height - innerHeight));
    // Persegue a rolagem com atraso curto: suaviza a roda do mouse sem prender a página.
    progress += (target - progress) * (1 - Math.exp(-9 * dt));
    sway += (pointer.x - sway) * (1 - Math.exp(-4 * dt));
    nod += (pointer.y - nod) * (1 - Math.exp(-4 * dt));
    const p = progress;

    const toDripper = smooth(0.24, 0.42, p);
    const toMug = smooth(0.58, 0.76, p);
    const y = mix(mix(GRINDER_Y, DRIPPER_Y, toDripper), MUG_Y, toMug);
    const narrow = camera.aspect < 0.8 ? 1.45 : 1;
    const orbit = p * 2.4 + sway * 0.9;
    const distance = (9.5 - Math.sin(p * Math.PI) * 0.8) * narrow;
    camera.position.set(
      Math.sin(orbit) * distance,
      y + 2.3 + toMug * 1.6 + nod * 2,
      Math.cos(orbit) * distance,
    );
    camera.lookAt(0, y - 0.1, 0);

    crank.rotation.y = -p * 42 - time * 0.8;
    mill.rotation.z = Math.sin(p * 90) * 0.02 * (1 - toDripper);
    beans.update(time, 1 - toDripper);
    grounds.update(time, smooth(0.08, 0.3, p) * (1 - smooth(0.5, 0.62, p)));

    const fill = smooth(0.6, 0.95, p);
    const surface = mix(-0.6, 0.56, fill);
    coffee.position.y = surface;
    const flow = smooth(0.46, 0.6, p) * (1 - smooth(0.94, 0.99, p));
    const top = DRIPPER_Y - 1;
    const bottom = MUG_Y + surface * 1.75;
    const length = (top - bottom) * smooth(0.46, 0.6, p);
    stream.visible = flow > 0.01;
    stream.scale.set(flow * (1 + Math.sin(time * 17) * 0.08), length, flow);
    stream.position.y = top - length / 2;

    background.lerpColors(COLORS[0]!, COLORS[1]!, toDripper).lerp(COLORS[2]!, toMug);
    stage.style.backgroundColor = background.getStyle();

    const visibility = [
      1 - smooth(0.22, 0.3, p),
      smooth(0.32, 0.42, p) * (1 - smooth(0.56, 0.64, p)),
      smooth(0.66, 0.78, p),
    ];
    const local = [p / 0.3, (p - 0.32) / 0.32, (p - 0.66) / 0.34];
    steps.forEach((step, i) => {
      step.style.opacity = String(visibility[i]);
      step.style.color = i === 0 ? '#22110c' : i === 1 ? '#ffffff' : '#ffc21a';
      // A palavra se abre, larga, enquanto a etapa acontece.
      words[i]!.style.fontStretch =
        `${mix(50, [112, 88, 86][i]!, clamp01(local[i]! * 1.3 + (i ? 0 : 0.3)))}%`;
    });
    renderer.render(scene, camera);
  };
  draw(0, 0);
  const stop = animateWhileVisible(section, draw);

  return () => {
    stop();
    resizer.disconnect();
    removeEventListener('pointermove', move);
    scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.geometry.dispose();
      (object.material as THREE.Material).dispose();
    });
    scene.environment?.dispose();
    renderer.dispose();
  };
}
