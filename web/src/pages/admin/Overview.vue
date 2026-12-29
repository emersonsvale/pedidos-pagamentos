<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useAction } from '../../admin';
import { api, type OrderSummary, type Overview, type Page, type ProductStats } from '../../api';
import AnimatedNumber from '../../components/AnimatedNumber.vue';
import RevenueChart from '../../components/RevenueChart.vue';
import { brl, statusLabel, when } from '../../format';
import { photoOf } from '../../photos';

const { busy, error, run } = useAction();
const days = ref(30);
const report = ref<Overview>();
const recent = ref<OrderSummary[]>([]);

watch(
  days,
  (value) =>
    run(async () => {
      const [overview, orders] = await Promise.all([
        api<Overview>('GET', `/admin/overview?days=${value}`),
        api<Page<OrderSummary>>('GET', '/admin/orders?limit=5'),
      ]);
      report.value = overview;
      recent.value = orders.items;
    }),
  { immediate: true },
);

const whole = (n: number) => String(Math.round(n));
const percent = (n: number) => `${Math.round(n)}%`;
const cards = computed(() => {
  if (!report.value) return [];
  const { current, previous } = report.value;
  const ticket = (t: typeof current) => (t.paidOrders ? t.revenueCents / t.paidOrders : 0);
  const rate = (t: typeof current) => (t.orders ? (t.paidOrders / t.orders) * 100 : 0);
  const change = (now: number, before: number) =>
    before ? Math.round(((now - before) / before) * 100) : null;
  return [
    {
      label: 'Faturamento',
      value: current.revenueCents,
      format: brl,
      change: change(current.revenueCents, previous.revenueCents),
    },
    {
      label: 'Pedidos pagos',
      value: current.paidOrders,
      format: whole,
      change: change(current.paidOrders, previous.paidOrders),
    },
    {
      label: 'Valor médio por pedido',
      value: ticket(current),
      format: brl,
      change: change(ticket(current), ticket(previous)),
    },
    {
      label: 'Pedidos que foram pagos',
      value: rate(current),
      format: percent,
      change: change(rate(current), rate(previous)),
    },
  ];
});

const units = (n: number) => `${n} ${n === 1 ? 'unidade' : 'unidades'}`;
const visits = (n: number) => `${n} ${n === 1 ? 'acesso' : 'acessos'}`;
const rankings = computed(() => {
  if (!report.value) return [];
  const { bestSellers, worstSellers, mostViewed } = report.value;
  const sold = (p: ProductStats) => ({
    size: p.sold,
    main: units(p.sold),
    side: brl(p.revenueCents),
  });
  return [
    { title: 'Mais vendidos', list: bestSellers, read: sold },
    { title: 'Menos vendidos', list: worstSellers, read: sold },
    {
      title: 'Mais acessados',
      list: mostViewed,
      read: (p: ProductStats) => ({ size: p.views, main: visits(p.views), side: units(p.sold) }),
    },
  ].map(({ title, list, read }) => {
    // A barra dos três usa o maior valor do relatório: "menos vendidos" não pode parecer cheio.
    const max =
      title === 'Mais acessados' ? (mostViewed[0]?.views ?? 1) : (bestSellers[0]?.sold ?? 1);
    return { title, rows: list.map((p) => ({ ...p, ...read(p), share: read(p).size / max })) };
  });
});
</script>

<template>
  <div class="admin-head">
    <h1>Visão geral</h1>
    <div class="segments" role="group" aria-label="Período">
      <button v-for="d in [7, 30, 90]" :key="d" :aria-pressed="days === d" @click="days = d">
        {{ d }} dias
      </button>
    </div>
  </div>
  <p v-if="error" class="notice error" role="alert">{{ error }}</p>
  <p v-if="!report && busy" role="status">Carregando…</p>

  <div v-if="report" class="overview" :aria-busy="busy">
    <dl class="tiles">
      <div v-for="card in cards" :key="card.label">
        <dt>{{ card.label }}</dt>
        <dd><AnimatedNumber :value="card.value" :format="card.format" /></dd>
        <small v-if="card.change === null">Sem período anterior para comparar</small>
        <small v-else>
          <b :class="card.change < 0 ? 'down' : 'up'"
            >{{ card.change < 0 ? '▼' : '▲' }} {{ Math.abs(card.change) }}%</b
          >
          sobre os {{ days }} dias anteriores
        </small>
      </div>
    </dl>

    <section class="card" aria-labelledby="t-revenue">
      <h2 id="t-revenue">Faturamento por dia</h2>
      <RevenueChart :key="report.daily.length" :daily="report.daily" />
    </section>

    <div class="trio">
      <section v-for="r in rankings" :key="r.title" class="card">
        <h2>{{ r.title }}</h2>
        <p v-if="!r.rows.length" class="muted">Nada neste período.</p>
        <ol class="ranking">
          <li v-for="(p, i) in r.rows" :key="p.id" :style="{ '--i': i }">
            <img v-if="photoOf(p.sku)" :src="photoOf(p.sku)" alt="" width="48" height="48" />
            <span v-else class="no-photo" aria-hidden="true">{{ p.name.charAt(0) }}</span>
            <div>
              <strong>{{ p.name }}</strong>
              <span class="meter"><i :style="{ width: `${p.share * 100}%` }" /></span>
              <small class="row"
                ><b>{{ p.main }}</b> <span>{{ p.side }}</span></small
              >
            </div>
          </li>
        </ol>
      </section>
    </div>

    <section class="card">
      <div class="row">
        <h2>Últimos pedidos</h2>
        <RouterLink to="/admin/pedidos">Ver todos</RouterLink>
      </div>
      <p v-if="!recent.length" class="muted">Nenhum pedido ainda.</p>
      <table v-else>
        <tbody>
          <tr v-for="o in recent" :key="o.id">
            <td>
              <RouterLink :to="`/admin/pedidos?id=${o.id}`">{{ o.customerName }}</RouterLink>
            </td>
            <td class="wide-only">{{ when(o.createdAt) }}</td>
            <td>
              <span class="badge" :data-status="o.status">{{ statusLabel(o.status) }}</span>
            </td>
            <td class="n">{{ brl(o.totalCents) }}</td>
          </tr>
        </tbody>
      </table>
    </section>
  </div>
</template>
