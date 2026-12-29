import * as THREE from 'three';
import { beanGeometry, beanMaterial, cherryGeometry, cherryMaterial, setUpLight } from './models';
import { animateWhileVisible, reducedMotion } from './motion';

interface Body {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  rotation: THREE.Euler;
  spin: THREE.Vector3;
  size: number;
  fall: number;
}

const random = (min: number, max: number) => min + Math.random() * (max - min);

/** Chuva de grãos e frutos de café que desvia do ponteiro. Devolve a função de limpeza. */
export function startBeans(canvas: HTMLCanvasElement, stage: HTMLElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  const scene = new THREE.Scene();
  setUpLight(renderer, scene);
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 60);
  camera.position.z = 16;

  // Luz de sol, de um lado só: a sombra dentro do sulco é o que dá volume ao grão.
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
  sun.position.set(-5, 6, 7);
  scene.add(sun);

  const small = stage.clientWidth < 700;
  const kinds = [
    { count: small ? 26 : 58, geometry: beanGeometry(), material: beanMaterial() },
    { count: small ? 6 : 13, geometry: cherryGeometry(), material: cherryMaterial() },
  ].map(({ count, geometry, material }) => {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    const tint = new THREE.Color();
    const bodies = Array.from({ length: count }, (_, i): Body => {
      mesh.setColorAt(i, tint.setScalar(random(0.75, 1.3)));
      return {
        position: new THREE.Vector3(random(-1, 1), random(-1, 1), random(-5, 5)),
        velocity: new THREE.Vector3(),
        rotation: new THREE.Euler(random(0, 6), random(0, 6), random(0, 6)),
        spin: new THREE.Vector3(random(-1, 1), random(-1, 1), random(-1, 1)),
        size: random(0.3, 0.62),
        fall: random(0.5, 1.25),
      };
    });
    scene.add(mesh);
    return { mesh, bodies };
  });

  const half = (z: number) => {
    const height = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * (camera.position.z - z);
    return { height, width: height * camera.aspect };
  };
  let placed = false;
  const resize = () => {
    const { clientWidth: width, clientHeight: height } = stage;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (placed) return;
    placed = true;
    for (const { bodies } of kinds) {
      for (const { position } of bodies) {
        const area = half(position.z);
        position.x *= area.width;
        position.y *= area.height;
      }
    }
  };
  resize();
  const resizer = new ResizeObserver(() => {
    resize();
    if (reducedMotion()) draw(0);
  });
  resizer.observe(stage);

  const pointer = new THREE.Vector2(99, 99);
  const move = (event: PointerEvent) => {
    const box = stage.getBoundingClientRect();
    pointer.set(
      ((event.clientX - box.left) / box.width) * 2 - 1,
      1 - ((event.clientY - box.top) / box.height) * 2,
    );
  };
  const leave = () => pointer.set(99, 99);
  const burst = () => push(3.8, 16);
  stage.addEventListener('pointermove', move);
  stage.addEventListener('pointerleave', leave);
  stage.addEventListener('pointerdown', move);
  stage.addEventListener('click', burst);

  function push(radius: number, force: number) {
    for (const { bodies } of kinds) {
      for (const body of bodies) {
        const area = half(body.position.z);
        const dx = body.position.x - pointer.x * area.width;
        const dy = body.position.y - pointer.y * area.height;
        const distance = Math.hypot(dx, dy) || 0.01;
        if (distance > radius) continue;
        const strength = ((1 - distance / radius) * force) / distance;
        body.velocity.x += dx * strength;
        body.velocity.y += dy * strength;
        body.spin.x += dy * strength * 0.25;
        body.spin.y += dx * strength * 0.25;
      }
    }
  }

  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const size = new THREE.Vector3();
  function draw(dt: number) {
    push(2.6, 60 * dt);
    const drag = Math.exp(-2.2 * dt);
    for (const { mesh, bodies } of kinds) {
      bodies.forEach((body, i) => {
        const { position, velocity, rotation, spin } = body;
        velocity.multiplyScalar(drag);
        // O giro volta aos poucos para um ritmo calmo depois de um empurrão.
        if (spin.length() > 1.4) spin.multiplyScalar(drag);
        position.x += velocity.x * dt;
        position.y += (velocity.y - body.fall) * dt;
        rotation.x += spin.x * dt;
        rotation.y += spin.y * dt;
        rotation.z += spin.z * dt;
        const area = half(position.z);
        if (position.y < -area.height - 1) {
          position.y = area.height + 1;
          position.x = random(-area.width, area.width);
        }
        if (Math.abs(position.x) > area.width + 1) position.x *= -0.98;
        matrix.compose(position, quaternion.setFromEuler(rotation), size.setScalar(body.size));
        mesh.setMatrixAt(i, matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
    renderer.render(scene, camera);
  }

  const stop = reducedMotion() ? () => {} : animateWhileVisible(stage, draw);
  draw(0);

  return () => {
    stop();
    resizer.disconnect();
    stage.removeEventListener('pointermove', move);
    stage.removeEventListener('pointerleave', leave);
    stage.removeEventListener('pointerdown', move);
    stage.removeEventListener('click', burst);
    for (const { mesh } of kinds) {
      mesh.geometry.dispose();
      mesh.material.dispose();
      mesh.dispose();
    }
    scene.environment?.dispose();
    renderer.dispose();
  };
}
