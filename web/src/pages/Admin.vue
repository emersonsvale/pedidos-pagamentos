<script setup lang="ts">
import { onMounted, reactive, ref, watch } from 'vue';
import {
  api,
  ApiError,
  messageOf,
  type OrderDetail,
  type OrderSummary,
  type Page,
  type Product,
} from '../api';
import OrderInfo from '../components/OrderInfo.vue';
import { brl, statusLabel, when } from '../format';

const session = ref<'checking' | 'out' | 'in'>('checking');
const tab = ref<'orders' | 'products'>('orders');
const error = ref('');
const busy = ref(false);
const login = reactive({ email: '', password: '' });

const status = ref('');
const orders = ref<OrderSummary[]>([]);
const ordersCursor = ref<string | null>(null);
const selected = ref<OrderDetail>();

const products = ref<Product[]>([]);
const productsCursor = ref<string | null>(null);
const emptyForm = {
  id: '',
  sku: '',
  name: '',
  description: '',
  price: '',
  grindable: false,
  active: true,
};
const form = reactive({ ...emptyForm });

/** Executa uma ação mostrando o andamento e o erro; sessão vencida volta para o login. */
async function run(action: () => Promise<void>) {
  busy.value = true;
  error.value = '';
  try {
    await action();
  } catch (e) {
    if (e instanceof ApiError && e.code === 'unauthenticated') session.value = 'out';
    else error.value = messageOf(e);
  } finally {
    busy.value = false;
  }
}

const loadOrders = (more = false) =>
  run(async () => {
    const query = new URLSearchParams({ limit: '20' });
    if (status.value) query.set('status', status.value);
    if (more && ordersCursor.value) query.set('cursor', ordersCursor.value);
    const page = await api<Page<OrderSummary>>('GET', `/admin/orders?${query}`);
    orders.value = more ? [...orders.value, ...page.items] : page.items;
    ordersCursor.value = page.nextCursor;
  });

const loadProducts = (more = false) =>
  run(async () => {
    const cursor = more && productsCursor.value ? `&cursor=${productsCursor.value}` : '';
    const page = await api<Page<Product>>('GET', `/admin/products?limit=20${cursor}`);
    products.value = more ? [...products.value, ...page.items] : page.items;
    productsCursor.value = page.nextCursor;
  });

const loadTab = () => (tab.value === 'orders' ? loadOrders() : loadProducts());

onMounted(async () => {
  await run(async () => {
    await api('GET', '/admin/session');
    session.value = 'in';
  });
  if (session.value === 'in') await loadTab();
  else session.value = 'out';
});
watch(tab, loadTab);
watch(status, () => {
  selected.value = undefined;
  void loadOrders();
});

async function signIn() {
  await run(async () => {
    await api('POST', '/admin/login', { body: { ...login } });
    login.password = '';
    session.value = 'in';
  });
  if (session.value === 'in') await loadTab();
}

const signOut = () =>
  run(async () => {
    await api('POST', '/admin/logout');
    selected.value = undefined;
    orders.value = [];
    session.value = 'out';
  });

const open = (id: string) =>
  run(async () => {
    selected.value = await api<OrderDetail>('GET', `/admin/orders/${id}`);
  });

function edit(product: Product) {
  const { priceCents, ...rest } = product;
  Object.assign(form, rest, { price: (priceCents / 100).toFixed(2).replace('.', ',') });
}

async function save() {
  const match = /^(\d{1,5})(?:[.,](\d{1,2}))?$/.exec(form.price.trim());
  if (!match) {
    error.value = 'Preço inválido. Use o formato 34,90.';
    return;
  }
  const { id, price: _, ...rest } = form;
  const body = {
    ...rest,
    priceCents: Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')),
  };
  await run(async () => {
    await api(id ? 'PUT' : 'POST', `/admin/products${id && `/${id}`}`, { body });
    Object.assign(form, emptyForm);
  });
  if (!error.value) await loadProducts();
}
</script>

<template>
  <div class="wrap page">
    <h1 class="title">Administração</h1>
    <p v-if="error" class="notice error" role="alert">{{ error }}</p>
    <p v-if="session === 'checking'" role="status">Carregando…</p>

    <form v-else-if="session === 'out'" class="panel narrow" @submit.prevent="signIn">
      <h2>Entrar</h2>
      <label
        >E-mail <input v-model.trim="login.email" type="email" required autocomplete="username"
      /></label>
      <label>
        Senha
        <input v-model="login.password" type="password" required autocomplete="current-password" />
      </label>
      <button class="primary" :disabled="busy">{{ busy ? 'Entrando…' : 'Entrar' }}</button>
    </form>

    <template v-else>
      <div class="row toolbar">
        <div class="tabs" role="group" aria-label="Seção">
          <button :aria-pressed="tab === 'orders'" @click="tab = 'orders'">Pedidos</button>
          <button :aria-pressed="tab === 'products'" @click="tab = 'products'">Produtos</button>
        </div>
        <button class="link" @click="signOut">Sair</button>
      </div>

      <div v-if="tab === 'orders'" class="order wide">
        <section class="panel" aria-label="Lista de pedidos">
          <div class="row">
            <label class="inline">
              Situação
              <select v-model="status">
                <option value="">Todas</option>
                <option value="awaiting_payment">Aguardando pagamento</option>
                <option value="paid">Pago</option>
                <option value="refunded">Reembolsado</option>
              </select>
            </label>
            <button class="link" :disabled="busy" @click="loadOrders()">Atualizar</button>
          </div>
          <p v-if="!orders.length" class="muted" role="status">
            {{ busy ? 'Carregando…' : 'Nenhum pedido aqui.' }}
          </p>
          <ul class="rows">
            <li v-for="order in orders" :key="order.id">
              <button :aria-pressed="selected?.id === order.id" @click="open(order.id)">
                <span>
                  <b>{{ order.customerName }}</b>
                  <small>{{ when(order.createdAt) }}</small>
                </span>
                <span class="end">
                  <b class="num">{{ brl(order.totalCents) }}</b>
                  <span class="badge" :data-status="order.status">{{
                    statusLabel(order.status)
                  }}</span>
                </span>
              </button>
            </li>
          </ul>
          <button v-if="ordersCursor" class="secondary" :disabled="busy" @click="loadOrders(true)">
            Ver mais
          </button>
        </section>
        <section class="panel" aria-label="Pedido selecionado">
          <p v-if="!selected" class="muted">Escolha um pedido para ver os detalhes.</p>
          <template v-else>
            <h2>{{ selected.customerName }}</h2>
            <p class="muted">{{ selected.customerEmail }}<br />{{ selected.id }}</p>
            <OrderInfo :order="selected" />
          </template>
        </section>
      </div>

      <div v-else class="order wide">
        <section class="panel" aria-label="Lista de produtos">
          <ul class="rows">
            <li v-for="product in products" :key="product.id">
              <button :aria-pressed="form.id === product.id" @click="edit(product)">
                <span>
                  <b>{{ product.name }}</b><small>{{ product.sku }}</small>
                </span>
                <span class="end">
                  <b class="num">{{ brl(product.priceCents) }}</b>
                  <small v-if="!product.active">Fora da loja</small>
                </span>
              </button>
            </li>
          </ul>
          <button
            v-if="productsCursor"
            class="secondary"
            :disabled="busy"
            @click="loadProducts(true)"
          >
            Ver mais
          </button>
        </section>
        <form class="panel" @submit.prevent="save">
          <h2>{{ form.id ? 'Editar produto' : 'Novo produto' }}</h2>
          <label
            >Nome <input v-model.trim="form.name" required minlength="2" maxlength="120"
          /></label>
          <label>
            SKU
            <input
              v-model.trim="form.sku"
              required
              pattern="[A-Z0-9\-]{2,40}"
              title="Letras maiúsculas, números e hífen"
            />
          </label>
          <label>Preço (R$) <input v-model="form.price" required inputmode="decimal" /></label>
          <label
            >Descrição <textarea v-model.trim="form.description" rows="3" maxlength="500" />
          </label>
          <label class="check"
            ><input v-model="form.grindable" type="checkbox" /> Cliente escolhe a moagem</label
          >
          <label class="check"
            ><input v-model="form.active" type="checkbox" /> À venda na loja</label
          >
          <div class="row">
            <button class="primary" :disabled="busy">{{ busy ? 'Salvando…' : 'Salvar' }}</button>
            <button
              v-if="form.id"
              type="button"
              class="link"
              @click="Object.assign(form, emptyForm)"
            >
              Cancelar
            </button>
          </div>
        </form>
      </div>
    </template>
  </div>
</template>
