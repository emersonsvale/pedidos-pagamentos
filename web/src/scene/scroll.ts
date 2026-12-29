import Lenis from 'lenis';
import type { Directive } from 'vue';
import { animateWhileVisible, reducedMotion } from './motion';

/** Rolagem com inércia na loja. Dentro das janelas a rolagem continua a do navegador. */
export function smoothScroll(): () => void {
  if (reducedMotion()) return () => {};
  const lenis = new Lenis({
    autoRaf: true,
    anchors: true,
    // Quanto da distância que falta é andada por quadro: menor desliza por mais tempo.
    lerp: 0.05,
    wheelMultiplier: 1.1,
    prevent: (node) => !!node.closest('dialog, textarea, select'),
  });
  return () => lenis.destroy();
}

const stops = new WeakMap<Element, () => void>();

/**
 * Põe em `--p` a posição do elemento na tela: -1 entrando por baixo, 0 no meio, 1 saindo por
 * cima. O CSS decide o que se move com isso.
 */
export const vParallax: Directive<HTMLElement> = {
  mounted(el) {
    if (reducedMotion()) return;
    let last = '';
    stops.set(
      el,
      animateWhileVisible(el, () => {
        const box = el.getBoundingClientRect();
        const reach = (innerHeight + box.height) / 2;
        const p = ((innerHeight / 2 - box.top - box.height / 2) / reach).toFixed(4);
        if (p !== last) el.style.setProperty('--p', (last = p));
      }),
    );
  },
  unmounted: (el) => stops.get(el)?.(),
};

/** Mostra o elemento, com um movimento, na primeira vez em que ele entra na tela. */
export const vReveal: Directive<HTMLElement> = {
  mounted(el) {
    if (reducedMotion()) return;
    el.classList.add('reveal');
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        el.classList.add('seen');
        observer.disconnect();
      },
      { rootMargin: '0px 0px -8%' },
    );
    observer.observe(el);
    stops.set(el, () => observer.disconnect());
  },
  unmounted: (el) => stops.get(el)?.(),
};
