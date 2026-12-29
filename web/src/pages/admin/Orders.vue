<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAction } from '../../admin';
import { api, type OrderDetail, type OrderSummary, type Page } from '../../api';
import OrderInfo from '../../components/OrderInfo.vue';
import SideSheet from '../../components/SideSheet.vue';
import { brl, statusLabel, when } from '../../format';

const FILTERS = [
  { value: '', label: 'Todos' },
  { value: 'awaiting_payment', label: 'Aguardando' },
  { value: 'paid', label: 'Pagos' },
  { value: 'refunded', label: 'Reembolsados' },
];

// Filtro, cliente e pedido aberto ficam no endereço: dá para voltar, recarregar e mandar o link.
const route = useRoute();
const router = useRouter();
const param = (name: string) => String(route.query[name] ?? '');
const status = computed(() => param('situacao'));
const email = computed(() => param('cliente'));
const openId = computed(() => param('id'));
const go = (change: Record<string, string | undefined>) =>
  router.push({ query: { ...route.query, ...change } });

const { busy, error, run } = useAction();
const orders = ref<OrderSummary[]>([]);
const cursor = ref<string | null>(null);
const selected = ref<OrderDetail>();

const load = (more = false) =>
  run(async () => {
    const query = new URLSearchParams({ limit: '20' });
    if (status.value) query.set('status', status.value);
    if (email.value) query.set('email', email.value);
    if (more && cursor.value) query.set('cursor', cursor.value);
    const page = await api<Page<OrderSummary>>('GET', `/admin/orders?${query}`);
    orders.value = more ? [...orders.value, ...page.items] : page.items;
    cursor.value = page.nextCursor;
  });
watch([status, email], () => load(), { immediate: true });

watch(
  openId,
  async (id) => {
    selected.value = undefined;
    if (!id) return;
    await run(async () => {
      const detail = await api<OrderDetail>('GET', `/admin/orders/${id}`);
      if (openId.value === id) selected.value = detail;
    });
  },
  { immediate: true },
);
</script>

<template>
  <div class="admin-head">
    <h1>Pedidos</h1>
    <div class="segments" role="group" aria-label="Situação">
      <button
        v-for="f in FILTERS"
        :key="f.value"
        :aria-pressed="status === f.value"
        @click="go({ situacao: f.value || undefined })"
      >
        {{ f.label }}
      </button>
    </div>
  </div>
  <p v-if="error" class="notice error" role="alert">{{ error }}</p>
  <p v-if="email" class="filter">
    Pedidos de <strong>{{ email }}</strong>
    <button class="link" @click="go({ cliente: undefined })">Ver de todos</button>
  </p>

  <section class="card">
    <p v-if="!orders.length" class="muted" role="status">
      {{ busy ? 'Carregando…' : 'Nenhum pedido aqui.' }}
    </p>
    <table v-else>
      <thead>
        <tr>
          <th>Cliente</th>
          <th class="wide-only">Data</th>
          <th>Situação</th>
          <th class="n">Total</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="o in orders" :key="o.id" class="clickable" @click="go({ id: o.id })">
          <td>
            <button class="cell">{{ o.customerName }}</button>
            <small>{{ o.customerEmail }}</small>
          </td>
          <td class="wide-only">{{ when(o.createdAt) }}</td>
          <td>
            <span class="badge" :data-status="o.status">{{ statusLabel(o.status) }}</span>
          </td>
          <td class="n">{{ brl(o.totalCents) }}</td>
        </tr>
      </tbody>
    </table>
    <button v-if="cursor" :disabled="busy" @click="load(true)">Ver mais</button>
  </section>

  <SideSheet v-if="selected" :title="selected.customerName" @close="go({ id: undefined })">
    <p class="muted">{{ selected.customerEmail }}</p>
    <p class="row">
      <span class="badge" :data-status="selected.status">{{ statusLabel(selected.status) }}</span>
      <span>{{ when(selected.createdAt) }}</span>
    </p>
    <OrderInfo :order="selected" />
    <p class="muted code">Pedido {{ selected.id }}</p>
  </SideSheet>
</template>
