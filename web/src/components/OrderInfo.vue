<script setup lang="ts">
import type { OrderDetail } from '../api';
import { brl, eventLabel, grindLines, sourceLabel, when } from '../format';

defineProps<{ order: OrderDetail }>();
</script>

<template>
  <h3>Itens</h3>
  <ul class="lines">
    <li v-for="item in order.items" :key="item.productId + item.coffees.map((c) => c.grind)">
      <span
        >{{ item.quantity }} × {{ item.name
        }}<small v-for="text in grindLines(item.coffees)" :key="text" class="cap">{{
          text
        }}</small></span
      >
      <span class="num">{{ brl(item.unitPriceCents * item.quantity) }}</span>
    </li>
    <li class="total">
      <span>Total</span><span class="num">{{ brl(order.totalCents) }}</span>
    </li>
  </ul>
  <h3>Histórico</h3>
  <ol class="history">
    <li v-for="(event, index) in order.history" :key="index">
      {{ eventLabel(event) }}
      <small>{{ when(event.createdAt) }}, via {{ sourceLabel(event.source) }}</small>
    </li>
  </ol>
</template>
