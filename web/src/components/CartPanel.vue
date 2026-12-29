<script setup lang="ts">
import type { Grind, Product } from '../api';
import { brl, grindLines } from '../format';
import { emailMask, personMask } from '../masks';
import { photoOf } from '../photos';
import MaskedInput from './MaskedInput.vue';

export interface CartLine {
  product: Product;
  /** Vazio quando o produto não tem café. */
  grinds: Grind[];
  quantity: number;
}

defineProps<{
  lines: CartLine[];
  count: number;
  total: number;
  sending: boolean;
  error: string;
}>();
defineEmits<{ change: [line: CartLine, delta: number, from: Element]; submit: [] }>();
const linesOf = (line: CartLine) =>
  grindLines(line.product.coffees.map((name, i) => ({ name, grind: line.grinds[i]! })));
const name = defineModel<string>('name', { required: true });
const email = defineModel<string>('email', { required: true });
</script>

<template>
  <h2 id="cart-title" class="row">
    Seu pedido
    <span v-if="count" :key="count" class="count num pop">{{ count }}</span>
  </h2>
  <p v-if="error" class="notice error" role="alert">{{ error }}</p>
  <p v-if="!lines.length" class="muted">
    Nada escolhido ainda. O que você adicionar aparece aqui, com o total.
  </p>
  <form v-else @submit.prevent="$emit('submit')">
    <TransitionGroup tag="ul" name="line" class="cart-lines">
      <li v-for="line in lines" :key="line.product.id + line.grinds">
        <img
          v-if="photoOf(line.product.sku)"
          :src="photoOf(line.product.sku)"
          alt=""
          width="64"
          height="64"
        />
        <div>
          <strong>{{ line.product.name }}</strong>
          <small v-for="text in linesOf(line)" :key="text" class="cap">{{ text }}</small>
          <div class="row">
            <div class="stepper small">
              <button
                type="button"
                :aria-label="`Tirar um ${line.product.name} do pedido`"
                @click="$emit('change', line, -1, $event.currentTarget as Element)"
              >
                −
              </button>
              <span class="num" aria-live="polite">{{ line.quantity }}</span>
              <button
                type="button"
                :aria-label="`Pôr mais um ${line.product.name} no pedido`"
                @click="$emit('change', line, 1, $event.currentTarget as Element)"
              >
                +
              </button>
            </div>
            <span class="num">{{ brl(line.product.priceCents * line.quantity) }}</span>
          </div>
        </div>
      </li>
    </TransitionGroup>
    <p class="sum">
      <span>Total no Pix</span><strong :key="total" class="num pop">{{ brl(total) }}</strong>
    </p>
    <label>
      Nome completo
      <MaskedInput
        v-model="name"
        :mask="personMask"
        required
        minlength="3"
        maxlength="100"
        autocomplete="name"
      />
    </label>
    <label>
      E-mail
      <MaskedInput
        v-model="email"
        :mask="emailMask"
        required
        type="email"
        maxlength="200"
        autocomplete="email"
      />
    </label>
    <button class="primary" :disabled="sending">
      {{ sending ? 'Criando pedido…' : 'Fazer pedido' }}
    </button>
    <small>O Pix aparece na próxima tela.</small>
  </form>
</template>
