<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import type { Product } from '../api';
import { brl } from '../format';
import { backdropOf, photoOf } from '../photos';
import { animateWhileVisible, reducedMotion } from '../scene/motion';

defineProps<{ products: Product[]; quantityOf: (product: Product) => number }>();
const emit = defineEmits<{
  add: [product: Product, from: Element];
  choose: [product: Product, from: Element];
}>();

function add(product: Product, from: Element) {
  if (product.coffees.length) emit('choose', product, from);
  else emit('add', product, from);
}

const section = ref<HTMLElement>();
let stop = () => {};
const written = new WeakMap<Element, string>();

/**
 * Cada produto gruda no topo e o seguinte sobe por cima. `--in` vai de 0 a 1 enquanto ele entra
 * e `--out` enquanto é coberto; o CSS transforma os dois em movimento.
 */
function draw() {
  const root = section.value!;
  const passed = -root.getBoundingClientRect().top / innerHeight;
  [...root.children].forEach((slide, index) => {
    const clamp = (value: number) => Math.min(Math.max(value, 0), 1).toFixed(3);
    const [entering, leaving] = [clamp(passed - index + 1), clamp(passed - index)];
    // Só mexe em quem mudou: no máximo dois produtos por quadro.
    if (written.get(slide) === entering + leaving) return;
    written.set(slide, entering + leaving);
    (slide as HTMLElement).style.setProperty('--in', entering);
    (slide as HTMLElement).style.setProperty('--out', leaving);
  });
}
onMounted(() => {
  if (!reducedMotion()) stop = animateWhileVisible(section.value!, draw);
});
onBeforeUnmount(() => stop());
</script>

<template>
  <section ref="section" class="showcase" aria-label="Produtos em destaque">
    <article
      v-for="product in products"
      :key="product.id"
      :class="backdropOf(product.sku)?.ink"
      :style="{ '--back': backdropOf(product.sku)?.back }"
    >
      <img :src="photoOf(product.sku)" alt="" width="800" height="800" loading="lazy" />
      <div class="showcase-copy">
        <h2>{{ product.name }}</h2>
        <p>{{ product.description }}</p>
        <div class="showcase-buy">
          <strong class="num">{{ brl(product.priceCents) }}</strong>
          <button class="button" @click="add(product, $event.currentTarget as Element)">
            {{ product.coffees.length ? 'Escolher moagem' : 'Adicionar ao pedido' }}
            <span v-if="quantityOf(product)" class="count num">{{ quantityOf(product) }}</span>
          </button>
        </div>
      </div>
    </article>
  </section>
</template>
