<script setup lang="ts">
import { ref } from 'vue';
import { useAction } from '../../admin';
import { api, type Customer, type Page } from '../../api';
import { brl, when } from '../../format';

const { busy, error, run } = useAction();
const customers = ref<Customer[]>([]);
const cursor = ref<string | null>(null);
const typed = ref('');
/** A busca em vigor: "Ver mais" continua ela, mesmo se o campo já mudou. */
let search = '';

const load = (more = false) =>
  run(async () => {
    if (!more) search = typed.value;
    const query = new URLSearchParams({ limit: '20' });
    if (search) query.set('search', search);
    if (more && cursor.value) query.set('cursor', cursor.value);
    const page = await api<Page<Customer>>('GET', `/admin/customers?${query}`);
    customers.value = more ? [...customers.value, ...page.items] : page.items;
    cursor.value = page.nextCursor;
  });
void load();
</script>

<template>
  <div class="admin-head">
    <h1>Clientes</h1>
    <form class="search" role="search" @submit.prevent="load()">
      <input
        v-model.trim="typed"
        type="search"
        aria-label="Nome ou e-mail"
        maxlength="100"
        placeholder="Nome ou e-mail"
      />
      <button :disabled="busy">Buscar</button>
    </form>
  </div>
  <p v-if="error" class="notice error" role="alert">{{ error }}</p>

  <section class="card">
    <p v-if="!customers.length" class="muted" role="status">
      {{ busy ? 'Carregando…' : 'Nenhum cliente encontrado.' }}
    </p>
    <table v-else>
      <thead>
        <tr>
          <th>Cliente</th>
          <th class="wide-only">Último pedido</th>
          <th class="n">Pedidos</th>
          <th class="n">Total pago</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="c in customers" :key="c.email">
          <td>
            <RouterLink :to="{ path: '/admin/pedidos', query: { cliente: c.email } }">{{
              c.name
            }}</RouterLink>
            <small>{{ c.email }}</small>
          </td>
          <td class="wide-only">{{ when(c.lastOrderAt) }}</td>
          <td class="n">{{ c.orders }}</td>
          <td class="n">{{ brl(c.paidCents) }}</td>
        </tr>
      </tbody>
    </table>
    <button v-if="cursor" :disabled="busy" @click="load(true)">Ver mais</button>
  </section>
</template>
