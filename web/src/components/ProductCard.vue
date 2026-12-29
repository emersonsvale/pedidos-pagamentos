<script setup lang="ts">
import { computed, ref } from 'vue';
import type { Product } from '../api';
import { brl } from '../format';
import { photoOf } from '../photos';
import { reducedMotion } from '../scene/motion';

const props = defineProps<{ product: Product; quantity: number }>();
const emit = defineEmits<{ change: [delta: number, from: Element] }>();

const photo = computed(() => photoOf(props.product.sku));
const frame = ref<HTMLElement>();

/** A foto se inclina na direção do ponteiro, como um cartão na mão. */
function tilt(event: PointerEvent) {
  if (event.pointerType !== 'mouse' || reducedMotion()) return;
  const card = event.currentTarget as HTMLElement;
  const box = card.getBoundingClientRect();
  card.style.setProperty('--x', String((event.clientX - box.left) / box.width - 0.5));
  card.style.setProperty('--y', String((event.clientY - box.top) / box.height - 0.5));
}
function rest(event: PointerEvent) {
  const card = event.currentTarget as HTMLElement;
  card.style.setProperty('--x', '0');
  card.style.setProperty('--y', '0');
}

function change(delta: number, event: MouseEvent) {
  if (delta > 0 && !reducedMotion()) {
    frame.value?.animate(
      [
        { scale: '1' },
        { scale: '0.93 0.88', offset: 0.25 },
        { scale: '1.04 1.07', offset: 0.6 },
        { scale: '1' },
      ],
      { duration: 520, easing: 'ease-out' },
    );
  }
  emit('change', delta, event.currentTarget as Element);
}
</script>

<template>
  <li class="product" @pointermove="tilt" @pointerleave="rest">
    <div ref="frame" class="photo">
      <img
        v-if="photo"
        :src="photo"
        :alt="product.name"
        width="800"
        height="800"
        loading="lazy"
        decoding="async"
      />
      <span v-else aria-hidden="true">{{ product.name.charAt(0) }}</span>
    </div>
    <h3>{{ product.name }}</h3>
    <p>{{ product.description }}</p>
    <div class="row">
      <strong class="price">{{ brl(product.priceCents) }}</strong>
      <div v-if="quantity" class="stepper">
        <button :aria-label="`Tirar um ${product.name}`" @click="change(-1, $event)">−</button>
        <span class="num" aria-live="polite">{{ quantity }}</span>
        <button :aria-label="`Pôr mais um ${product.name}`" @click="change(1, $event)">+</button>
      </div>
      <button v-else class="primary" @click="change(1, $event)">
        Adicionar<span class="sr"> {{ product.name }}</span>
      </button>
    </div>
  </li>
</template>
