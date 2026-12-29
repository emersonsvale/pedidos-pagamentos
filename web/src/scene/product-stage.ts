import * as THREE from 'three';
import { modelFor, setUpLight } from './models';
import { animateWhileVisible, reducedMotion } from './motion';

/**
 * Um único contexto WebGL desenha todos os cartões e copia o resultado para o canvas 2D de cada
 * um. Os navegadores limitam os contextos por página, então um por produto não escalaria.
 */
let shared: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.Camera } | undefined;

function getShared() {
  if (shared) return shared;
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setSize(480, 400, false);
  const scene = new THREE.Scene();
  setUpLight(renderer, scene);
  const camera = new THREE.PerspectiveCamera(28, 480 / 400, 0.1, 30);
  camera.position.set(0, 1.5, 5.6);
  camera.lookAt(0, 0, 0);
  shared = { renderer, scene, camera };
  return shared;
}

export function startProduct(canvas: HTMLCanvasElement, card: HTMLElement, sku: string) {
  const { renderer, scene, camera } = getShared();
  canvas.width = 480;
  canvas.height = 400;
  const context = canvas.getContext('2d')!;
  const model = modelFor(sku);
  const crank = model.getObjectByName('crank');
  const baseScale = model.scale.x;

  let turn = -0.5;
  let speed = 0.35;
  let lift = 0;
  let hover = false;
  let tilt = 0;
  let targetTilt = 0;

  const enter = () => (hover = true);
  const leave = () => {
    hover = false;
    targetTilt = 0;
  };
  const move = (event: PointerEvent) => {
    const box = card.getBoundingClientRect();
    targetTilt = ((event.clientY - box.top) / box.height - 0.5) * 0.7;
  };
  /** Pirueta quando o produto entra no pedido. */
  const spin = () => (speed = 13);
  card.addEventListener('pointerenter', enter);
  card.addEventListener('pointerleave', leave);
  card.addEventListener('pointermove', move);

  const draw = (dt: number, time: number) => {
    const ease = 1 - Math.exp(-5 * dt);
    speed += ((hover ? 1.7 : 0.35) - speed) * ease * 0.6;
    lift += ((hover ? 1 : 0) - lift) * ease;
    tilt += (targetTilt - tilt) * ease;
    turn += speed * dt;
    model.rotation.set(tilt, turn, 0);
    model.position.y = Math.sin(time * 1.4 + sku.length) * 0.05 + lift * 0.1;
    model.scale.setScalar(baseScale * (1 + lift * 0.1));
    if (crank) crank.rotation.y -= speed * dt * 2.4;
    scene.add(model);
    renderer.render(scene, camera);
    scene.remove(model);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(renderer.domElement, 0, 0);
  };
  draw(0, 0);
  const stop = reducedMotion() ? () => {} : animateWhileVisible(canvas, draw);

  return {
    spin,
    dispose() {
      stop();
      card.removeEventListener('pointerenter', enter);
      card.removeEventListener('pointerleave', leave);
      card.removeEventListener('pointermove', move);
      model.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        object.geometry.dispose();
        (object.material as THREE.Material).dispose();
      });
    },
  };
}
