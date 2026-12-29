<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import type { Product } from '../api';
import { brl } from '../format';

const props = defineProps<{ product: Product; quantity: number }>();
const emit = defineEmits<{ change: [delta: number, from: Element] }>();

const card = ref<HTMLElement>();
const canvas = ref<HTMLCanvasElement>();
let stage: { spin(): void; dispose(): void } | undefined;
let gone = false;

onMounted(async () => {
  try {
    const { startProduct } = await import('../scene/product-stage');
    if (!gone) stage = startProduct(canvas.value!, card.value!, props.product.sku);
  } catch (error) {
    console.warn('Produto em 3D indisponível', error);
  }
});
onBeforeUnmount(() => {
  gone = true;
  stage?.dispose();
});

function change(delta: number, event: MouseEvent) {
  if (delta > 0) stage?.spin();
  emit('change', delta, event.currentTarget as Element);
}
</script>

<template>
  <li ref="card" class="product">
    <canvas ref="canvas" aria-hidden="true" />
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
