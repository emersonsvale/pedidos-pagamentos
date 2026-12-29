<script setup lang="ts">
import { brl, when } from '../format';
import { savedOrders } from '../storage';

const orders = savedOrders();
</script>

<template>
  <div class="wrap page">
    <h1 class="title">Meus pedidos</h1>
    <p v-if="!orders.length" class="notice">
      Nenhum pedido feito neste navegador. <RouterLink to="/">Ver a loja</RouterLink>
    </p>
    <ul v-else class="lines panel">
      <li v-for="order in orders" :key="order.id">
        <RouterLink :to="`/pedidos/${order.id}`">Pedido de {{ when(order.createdAt) }}</RouterLink>
        <span class="num">{{ brl(order.totalCents) }}</span>
      </li>
    </ul>
  </div>
</template>
