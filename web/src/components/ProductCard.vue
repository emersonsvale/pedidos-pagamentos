<script setup lang="ts">
import { computed, ref } from 'vue';
import type { Product } from '../api';
import { brl } from '../format';
import { photoOf } from '../photos';
import { reducedMotion } from '../scene/motion';
import { vParallax, vReveal } from '../scene/scroll';

const props = defineProps<{ product: Product; quantity: number }>();
const emit = defineEmits<{ change: [delta: number, from: Element]; choose: [from: Element] }>();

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
  <li v-reveal class="product" @pointermove="tilt" @pointerleave="rest">
    <button
      ref="frame"
      v-parallax
      class="photo"
      :aria-label="`Ver ${product.name}`"
      @click="$emit('choose', $event.currentTarget as Element)"
    >
      <img v-if="photo" :src="photo" alt="" width="800" height="800" decoding="async" />
      <span v-else aria-hidden="true">{{ product.name.charAt(0) }}</span>
    </button>
    <h3>{{ product.name }}</h3>
    <p>{{ product.description }}</p>
    <div class="price">
      <strong>{{ brl(product.priceCents) }}</strong> no Pix
    </div>
    <button
      v-if="product.coffees.length"
      class="primary"
      @click="$emit('choose', $event.currentTarget as Element)"
    >
      Escolher moagem<span class="sr"> de {{ product.name }}</span>
      <span v-if="quantity" class="count num">{{ quantity }}</span>
    </button>
    <div v-else-if="quantity" class="stepper">
      <button :aria-label="`Tirar um ${product.name}`" @click="change(-1, $event)">−</button>
      <span class="num" aria-live="polite">{{ quantity }}</span>
      <button :aria-label="`Pôr mais um ${product.name}`" @click="change(1, $event)">+</button>
    </div>
    <button v-else class="primary" @click="change(1, $event)">
      Adicionar<span class="sr"> {{ product.name }}</span>
    </button>
  </li>
</template>
