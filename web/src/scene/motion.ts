export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Laço de animação que para sozinho quando o elemento sai da tela ou a aba fica oculta. */
export function animateWhileVisible(element: Element, draw: (dt: number, time: number) => void) {
  let frame = 0;
  let last = 0;
  let visible = false;
  const loop = (now: number) => {
    // Limita o passo: ao voltar de outra aba, nada pode dar um salto.
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    draw(dt, now / 1000);
    frame = requestAnimationFrame(loop);
  };
  const update = () => {
    cancelAnimationFrame(frame);
    if (visible && !document.hidden) {
      last = performance.now();
      frame = requestAnimationFrame(loop);
    }
  };
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry?.isIntersecting ?? false;
    update();
  });
  observer.observe(element);
  document.addEventListener('visibilitychange', update);
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    document.removeEventListener('visibilitychange', update);
  };
}
