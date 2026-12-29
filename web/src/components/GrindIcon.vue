<script setup lang="ts">
import type { Grind } from '../api';

defineProps<{ grind: Grind }>();

/** Pó desenhado em espiral: quanto mais fina a moagem, mais partículas e menores. */
function grains(count: number, radius: number) {
  return Array.from({ length: count }, (_, i) => {
    const distance = 11.5 * Math.sqrt((i + 0.5) / count);
    const angle = i * 2.4;
    return {
      cx: (16 + Math.cos(angle) * distance).toFixed(1),
      cy: (16 + Math.sin(angle) * distance).toFixed(1),
      r: (radius * (i % 3 ? 1 : 0.72)).toFixed(2),
    };
  });
}
const DUST = { coarse: grains(9, 3.1), medium: grains(22, 1.75), fine: grains(58, 0.95) };
</script>

<template>
  <svg class="grind-icon" viewBox="0 0 32 32" aria-hidden="true">
    <g v-if="grind === 'whole'" transform="rotate(-35 16 16)">
      <ellipse cx="16" cy="16" rx="12" ry="8.6" />
      <path d="M4.5 16 C9 11.5 12 20 16 16 S23 11.5 27.5 16" />
    </g>
    <template v-else><circle v-for="(dot, i) in DUST[grind]" :key="i" v-bind="dot" /></template>
  </svg>
</template>
