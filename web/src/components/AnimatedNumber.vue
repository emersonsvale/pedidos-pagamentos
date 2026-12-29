<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { reducedMotion } from '../scene/motion';

/** Conta do valor anterior até o novo. Leitor de tela recebe só o valor final. */
const props = defineProps<{ value: number; format: (value: number) => string }>();
const DURATION = 900;

const shown = ref(0);
let frame = 0;
watch(
  () => props.value,
  (target) => {
    cancelAnimationFrame(frame);
    if (reducedMotion() || document.hidden) return void (shown.value = target);
    const from = shown.value;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(Math.max((now - start) / DURATION, 0), 1);
      shown.value = t === 1 ? target : from + (target - from) * (1 - (1 - t) ** 4);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  },
  { immediate: true },
);
onBeforeUnmount(() => cancelAnimationFrame(frame));
</script>

<template>
  <span aria-hidden="true">{{ format(shown) }}</span>
  <span class="sr">{{ format(value) }}</span>
</template>
