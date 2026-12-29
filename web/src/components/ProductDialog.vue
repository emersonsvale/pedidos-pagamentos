<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { Grind, Product } from '../api';
import { brl } from '../format';
import { photoOf } from '../photos';
import GrindPicker from './GrindPicker.vue';
import KitPicker from './KitPicker.vue';

const props = defineProps<{ product: Product }>();
const emit = defineEmits<{ add: [quantity: number, grinds: Grind[]]; close: [] }>();

const dialog = ref<HTMLDialogElement>();
const grinds = ref<Grind[]>(props.product.coffees.map(() => 'whole'));
const quantity = ref(1);
const total = computed(() => props.product.priceCents * quantity.value);

// showModal prende o foco e fecha com Esc; ao fechar, o foco volta ao botão que abriu.
onMounted(() => dialog.value!.showModal());

function add() {
  dialog.value!.close();
  emit('add', quantity.value, grinds.value);
}
</script>

<template>
  <dialog
    ref="dialog"
    class="product-dialog"
    autofocus
    aria-labelledby="dialog-title"
    @close="$emit('close')"
    @click.self="dialog!.close()"
  >
    <form @submit.prevent="add">
      <img v-if="photoOf(product.sku)" :src="photoOf(product.sku)" alt="" />
      <div class="dialog-body">
        <div class="row">
          <h2 id="dialog-title">{{ product.name }}</h2>
          <button type="button" class="close" aria-label="Fechar" @click="dialog!.close()">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4 16 16M16 4 4 16" /></svg>
          </button>
        </div>
        <p>{{ product.description }}</p>
        <KitPicker v-if="product.coffees.length > 1" v-model="grinds" :coffees="product.coffees" />
        <GrindPicker v-else-if="grinds[0]" v-model="grinds[0]" />
        <div class="dialog-buy">
          <div class="stepper" role="group" aria-label="Quantidade">
            <button
              type="button"
              aria-label="Diminuir quantidade"
              :disabled="quantity === 1"
              @click="quantity--"
            >
              −
            </button>
            <span class="num" aria-live="polite">{{ quantity }}</span>
            <button
              type="button"
              aria-label="Aumentar quantidade"
              :disabled="quantity === 99"
              @click="quantity++"
            >
              +
            </button>
          </div>
          <button class="primary">
            Adicionar <span class="num">{{ brl(total) }}</span>
          </button>
        </div>
      </div>
    </form>
  </dialog>
</template>
