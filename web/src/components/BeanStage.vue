<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';

const canvas = ref<HTMLCanvasElement>();
let stop: (() => void) | undefined;
let gone = false;

onMounted(async () => {
  try {
    // O 3D é decoração: chega depois do conteúdo e, sem WebGL, a página segue sem ele.
    const { startBeans } = await import('../scene/beans');
    if (!gone) stop = startBeans(canvas.value!, canvas.value!.parentElement!);
  } catch (error) {
    console.warn('Animação 3D indisponível', error);
  }
});
onBeforeUnmount(() => {
  gone = true;
  stop?.();
});
</script>

<template><canvas ref="canvas" class="beans" aria-hidden="true" /></template>
