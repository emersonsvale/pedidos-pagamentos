<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { reducedMotion } from '../scene/motion';

const STEPS = [
  { word: 'Moer', text: 'O grão inteiro guarda o aroma. Moa só na hora de preparar.' },
  { word: 'Passar', text: 'Água quente, sem pressa, em círculos do centro para a borda.' },
  { word: 'Servir', text: 'Pronto. Falta só escolher o seu.', link: 'Escolher meu café' },
];

const section = ref<HTMLElement>();
const canvas = ref<HTMLCanvasElement>();
let stop: (() => void) | undefined;
let gone = false;

onMounted(async () => {
  if (reducedMotion()) return;
  try {
    const { startRitual } = await import('../scene/ritual');
    if (!gone) stop = startRitual(canvas.value!, section.value!);
  } catch (error) {
    console.warn('Cena 3D indisponível', error);
    // Sem a cena, três telas vazias de rolagem não fazem sentido.
    if (section.value) section.value.hidden = true;
  }
});
onBeforeUnmount(() => {
  gone = true;
  stop?.();
});
</script>

<template>
  <section ref="section" class="ritual" aria-label="Do grão à xícara">
    <div class="ritual-stage">
      <canvas ref="canvas" aria-hidden="true" />
      <ol>
        <li v-for="step in STEPS" :key="step.word">
          <h2>{{ step.word }}</h2>
          <div>
            <p>{{ step.text }}</p>
            <a v-if="step.link" class="button primary" href="#produtos">{{ step.link }}</a>
          </div>
        </li>
      </ol>
    </div>
  </section>
</template>
