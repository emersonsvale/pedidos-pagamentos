import * as THREE from 'three';

/** Texturas geradas no carregamento: nada para baixar e nenhum arquivo de terceiros. */

function hash(x: number, y: number, seed: number) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Ruído suave de 0 a 1 que se repete a cada `period`, para a textura não mostrar emenda. */
function noise(x: number, y: number, period: number, seed: number) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  // Sem funções auxiliares aqui: isto roda milhões de vezes ao abrir a página.
  const left = ((x0 % period) + period) % period;
  const top = ((y0 % period) + period) % period;
  const right = left + 1 === period ? 0 : left + 1;
  const bottom = top + 1 === period ? 0 : top + 1;
  const a = hash(left, top, seed);
  const b = hash(left, bottom, seed);
  const upper = a + (hash(right, top, seed) - a) * u;
  return upper + (b + (hash(right, bottom, seed) - b) * u - upper) * v;
}

export function fractal(x: number, y: number, period: number, octaves: number, seed = 1) {
  let sum = 0;
  let weight = 0.5;
  let total = 0;
  for (let i = 0, scale = 1; i < octaves; i++, scale *= 2) {
    sum += noise(x * scale, y * scale, period * scale, seed + i) * weight;
    total += weight;
    weight /= 2;
  }
  return sum / total;
}

type Pixel = (u: number, v: number) => [number, number, number];

export function paint(
  size: number,
  pixel: Pixel,
  options: { color?: boolean; repeat?: number } = {},
) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, g, b] = pixel(x / size, y / size);
      const at = (y * size + x) * 4;
      data[at] = r * 255;
      data[at + 1] = g * 255;
      data[at + 2] = b * 255;
      data[at + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.setScalar(options.repeat ?? 1);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  if (options.color) texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

const grey = (value: number): [number, number, number] => [value, value, value];
const mix = (a: number[], b: number[], t: number) =>
  a.map((v, i) => v + (b[i]! - v) * t) as [number, number, number];

/** Pele enrugada do grão torrado: rugas alongadas e poros. */
export const beanBump = () =>
  paint(256, (u, v) => {
    const wrinkle = fractal(u * 5, v * 14, 0x4000, 4, 3);
    const pore = fractal(u * 40, v * 40, 40, 2, 9);
    return grey(wrinkle * 0.75 + pore * 0.25);
  });

/** Riscos finos na horizontal, como aço escovado no torno. */
export const brushedSteel = () =>
  paint(256, (u, v) =>
    grey(0.35 + 0.4 * noise(0, v * 220, 220, 5) + 0.15 * fractal(u * 8, v * 8, 8, 3, 2)),
  );

export const wood = () =>
  paint(
    256,
    (u, v) => {
      const warp = fractal(u * 3, v * 3, 3, 3, 11);
      const grain = 0.5 + 0.5 * Math.sin((u * 9 + warp * 2.4) * Math.PI * 2);
      const fibre = fractal(u * 90, v * 6, 90, 2, 4);
      return mix([0.2, 0.09, 0.045], [0.5, 0.27, 0.13], grain * 0.55 + fibre * 0.45);
    },
    { color: true },
  );

/** Respingos redondos de tamanhos variados, um por célula no máximo. Vai de 0 a 1. */
function speckle(u: number, v: number, columns: number, rows: number, seed: number) {
  const x = u * columns;
  const y = v * rows;
  let mask = 0;
  for (let i = Math.floor(x) - 1; i <= Math.floor(x) + 1; i++) {
    for (let j = Math.floor(y) - 1; j <= Math.floor(y) + 1; j++) {
      const column = (i + columns) % columns;
      const luck = hash(column, j, seed);
      if (luck > 0.3) continue;
      const dx = x - i - hash(column, j, seed + 1);
      const dy = y - j - hash(column, j, seed + 2);
      const radius = 0.06 + 0.3 * hash(column, j, seed + 3) ** 3;
      mask = Math.max(mask, Math.min(Math.max((radius - Math.hypot(dx, dy)) * 14 + 0.5, 0), 1));
    }
  }
  return mask;
}

/** Esmalte com respingos escuros, típico de caneca de ágata. */
export const enamel = (base: [number, number, number], speck: [number, number, number]) =>
  paint(
    384,
    (u, v) => {
      const tone = 0.93 + 0.07 * fractal(u * 6, v * 6, 6, 3, 8);
      const mask = speckle(u, v, 54, 34, 21);
      return mix(
        base.map((c) => c * tone),
        speck,
        mask,
      );
    },
    { color: true },
  );

export const softBumps = (scale: number, seed = 1) =>
  paint(256, (u, v) => grey(fractal(u * scale, v * scale, scale, 4, seed)));

export const paper = () =>
  paint(
    256,
    (u, v) => {
      const fibre =
        fractal(u * 40, v * 40, 40, 3, 17) * 0.7 + noise(u * 120, v * 30, 0x4000, 18) * 0.3;
      return mix([0.72, 0.56, 0.38], [0.88, 0.74, 0.55], fibre);
    },
    { color: true },
  );

/** Superfície do café: escura no centro, com o anel dourado de creme na borda e bolhas. */
export const coffeeTop = () =>
  paint(
    256,
    (u, v) => {
      const radius = Math.hypot(u - 0.5, v - 0.5) * 2;
      const swirl = fractal(u * 7, v * 7, 7, 4, 30);
      const ring = Math.min(Math.max((radius + swirl * 0.22 - 0.95) * 7, 0), 1);
      const bubble = noise(u * 60, v * 60, 60, 33) > 0.9 && radius > 0.8 ? 0.35 : 0;
      return mix([0.075, 0.028, 0.012], [0.62, 0.34, 0.14], Math.min(ring * 0.85 + bubble, 1));
    },
    { color: true },
  );

/** Fumaça: mancha suave com transparência, usada nos planos de vapor. */
export function steamTexture() {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const edge = Math.max(0, 1 - Math.hypot(u - 0.5, v - 0.5) * 2.1);
      const alpha = edge ** 1.6 * fractal(u * 4, v * 4, 4, 4, 41);
      data.set([255, 255, 255, alpha * 255], (y * size + x) * 4);
    }
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
