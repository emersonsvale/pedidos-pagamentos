import { reducedMotion } from './motion';

const DURATION = 2.7;
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** Café que sobe até cobrir a tela e depois escoa. `onCovered` roda com a tela coberta. */
export function pourOverScreen(onCovered: () => void) {
  if (reducedMotion()) return onCovered();
  const canvas = document.createElement('canvas');
  canvas.className = 'pour';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.append(canvas);
  const context = canvas.getContext('2d')!;
  const start = performance.now();
  let covered = false;

  const bubbles = Array.from({ length: 34 }, () => ({
    x: Math.random(),
    y: Math.random(),
    r: 3 + Math.random() * 13,
    speed: 0.25 + Math.random() * 0.5,
  }));

  const frame = (now: number) => {
    const time = (now - start) / 1000;
    const progress = time / DURATION;
    const width = (canvas.width = innerWidth);
    const height = (canvas.height = innerHeight);
    const swell = Math.min(80, height * 0.1);
    // Metade do tempo enchendo; na outra metade o fundo sobe e o café sai por cima.
    const rising = ease(Math.min(progress / 0.48, 1));
    const leaving = ease(Math.min(Math.max((progress - 0.55) / 0.45, 0), 1));
    const reach = height + swell * 2;
    const top = height + swell - rising * reach;
    const bottom = height + swell - leaving * (reach + swell);

    const wave = (x: number, phase: number) =>
      Math.sin((x / width) * 7 + time * 5 + phase) * swell * 0.45 +
      Math.sin((x / width) * 13 - time * 3.4 + phase) * swell * 0.2;
    const band = (color: string, offset: number, phase: number) => {
      context.fillStyle = color;
      context.beginPath();
      for (let x = 0; x <= width + 12; x += 12) context.lineTo(x, top + offset + wave(x, phase));
      for (let x = width + 12; x >= -12; x -= 12)
        context.lineTo(x, bottom + wave(x, phase + 2) - offset);
      context.fill();
    };
    // A espuma aparece na borda de cima, por trás do café.
    band('#ffc21a', -swell * 0.55, 1.2);
    band('#c98246', -swell * 0.25, 0.5);
    band('#22110c', 0, 0);

    context.fillStyle = '#5a2a16';
    for (const bubble of bubbles) {
      const y = height - ((bubble.y + time * bubble.speed) % 1) * height;
      if (y < top + swell || y > bottom - swell) continue;
      context.beginPath();
      context.arc(bubble.x * width, y, bubble.r, 0, Math.PI * 2);
      context.fill();
    }

    if (!covered && progress > 0.5) {
      covered = true;
      onCovered();
    }
    if (progress < 1) requestAnimationFrame(frame);
    else canvas.remove();
  };
  requestAnimationFrame(frame);
  // Em aba oculta o navegador pausa os quadros; a confirmação não pode depender deles.
  setTimeout(() => {
    if (covered) return;
    covered = true;
    onCovered();
  }, DURATION * 1000);
}

/** Joga um grão do botão até a xícara do pedido. */
export function tossBean(from: Element, to: Element): Promise<void> {
  if (reducedMotion()) return Promise.resolve();
  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  const x0 = a.left + a.width / 2;
  const y0 = a.top + a.height / 2;
  const x1 = b.left + b.width / 2;
  const y1 = Math.min(Math.max(b.top + 14, 0), innerHeight);
  const peak = Math.min(y0, y1) - 150;
  const tosses = [0, 1, 2].map((index) => {
    const bean = document.createElement('div');
    bean.className = 'toss';
    bean.setAttribute('aria-hidden', 'true');
    document.body.append(bean);
    const steps = 24;
    const bend = (index - 1) * 70;
    const frames = Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps;
      const x = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * ((x0 + x1) / 2 + bend) + t * t * x1;
      const y = (1 - t) ** 2 * y0 + 2 * (1 - t) * t * peak + t * t * y1;
      const spin = t * (540 + index * 160);
      return { transform: `translate(${x}px, ${y}px) rotate(${spin}deg) scale(${1.2 - t * 0.5})` };
    });
    const animation = bean.animate(frames, {
      duration: 720,
      delay: index * 70,
      easing: 'cubic-bezier(.45,.1,.7,.9)',
      fill: 'both',
    });
    return animation.finished.catch(() => {}).then(() => bean.remove());
  });
  return Promise.all(tosses).then(() => {});
}
