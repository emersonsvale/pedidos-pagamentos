<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { animateWhileVisible, reducedMotion } from '../scene/motion';

/** Xícara cujo nível acompanha `level` (0 a 1), com o café balançando a cada mudança. */
const props = defineProps<{ level: number; dripping?: boolean }>();

const TOP = 34;
const BOTTOM = 112;
const svg = ref<SVGSVGElement>();
const back = ref('');
const front = ref('');
let current = 0;
let speed = 0;
let slosh = 0;
let stop = () => {};

function surface(y: number, amplitude: number, time: number, phase: number) {
  let path = `M20 ${BOTTOM + 8}`;
  for (let x = 20; x <= 120; x += 5) {
    path += ` L${x} ${(y + Math.sin(x / 13 + time * 4 + phase) * amplitude).toFixed(1)}`;
  }
  return `${path} L120 ${BOTTOM + 8} Z`;
}

function draw(dt: number, time: number) {
  // Mola levemente subamortecida: passa um pouco do nível e volta.
  speed += ((props.level - current) * 60 - speed * 9) * dt;
  current += speed * dt;
  slosh += (Math.min(Math.abs(speed) * 7, 7) - slosh) * Math.min(dt * 4, 1);
  const y = BOTTOM + 4 - Math.max(current, 0) * (BOTTOM - TOP);
  back.value = surface(y - 3, 1.6 + slosh, time, 1.8);
  front.value = surface(y, 1.2 + slosh, time, 0);
}

onMounted(() => {
  current = props.level;
  draw(0, 0);
  if (!reducedMotion()) stop = animateWhileVisible(svg.value!, draw);
});
onBeforeUnmount(() => stop());
</script>

<template>
  <svg ref="svg" class="cup" viewBox="0 0 160 140" aria-hidden="true">
    <defs>
      <clipPath id="cup-inside">
        <path d="M27 26 H113 L108 98 Q106 114 90 114 H50 Q34 114 32 98 Z" />
      </clipPath>
    </defs>
    <path class="cup-handle" d="M112 46 h10 a20 20 0 0 1 0 40 h-13" />
    <path class="cup-body" d="M22 20 H118 L112 100 Q110 120 90 120 H50 Q30 120 28 100 Z" />
    <g clip-path="url(#cup-inside)">
      <path class="crema" :d="back" />
      <path class="coffee" :d="front" />
    </g>
    <circle v-if="dripping" class="drip" cx="70" cy="0" r="5" />
  </svg>
</template>
