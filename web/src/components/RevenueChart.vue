<script setup lang="ts">
import { computed, ref } from 'vue';
import type { Overview } from '../api';
import { brl, dayLabel } from '../format';

const props = defineProps<{ daily: Overview['daily'] }>();

const active = ref<number>();
/** Teto redondo: 1, 2 ou 5 vezes uma potência de dez, para o eixo ter números limpos. */
const top = computed(() => {
  const max = Math.max(...props.daily.map((d) => d.revenueCents), 10_000);
  const power = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 5, 10].map((n) => n * power).find((n) => n >= max)!;
});
const ticks = computed(() => [top.value, top.value / 2, 0]);
const reais = (cents: number) => `R$ ${(cents / 100).toLocaleString('pt-BR')}`;
const current = computed(() =>
  active.value === undefined ? undefined : props.daily[active.value],
);
/** Datas embaixo: no máximo sete, para não encavalar. */
const every = computed(() => Math.ceil(props.daily.length / 7));
</script>

<template>
  <figure class="chart" @pointerleave="active = undefined">
    <div class="chart-plot" aria-hidden="true">
      <span
        v-for="tick in ticks"
        :key="tick"
        class="tick"
        :style="{ bottom: `${(tick / top) * 100}%` }"
      >
        <em>{{ reais(tick) }}</em>
      </span>
      <div class="bars">
        <div
          v-for="(d, i) in daily"
          :key="d.day"
          :class="{ on: active === i }"
          @pointerenter="active = i"
        >
          <i :style="{ height: `${(d.revenueCents / top) * 100}%`, '--i': i / daily.length }" />
          <span v-if="(daily.length - 1 - i) % every === 0">{{ dayLabel(d.day) }}</span>
        </div>
      </div>
      <div v-if="current" class="tip" :style="{ '--at': (active! + 0.5) / daily.length }">
        <strong>{{ brl(current.revenueCents) }}</strong>
        {{ dayLabel(current.day) }}, {{ current.paidOrders }}
        {{ current.paidOrders === 1 ? 'pedido pago' : 'pedidos pagos' }}
      </div>
    </div>
    <details>
      <summary>Ver em tabela</summary>
      <table>
        <thead>
          <tr>
            <th>Dia</th>
            <th class="n">Pedidos pagos</th>
            <th class="n">Faturamento</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="d in [...daily].reverse()" :key="d.day">
            <td>{{ dayLabel(d.day) }}</td>
            <td class="n">{{ d.paidOrders }}</td>
            <td class="n">{{ brl(d.revenueCents) }}</td>
          </tr>
        </tbody>
      </table>
    </details>
  </figure>
</template>
