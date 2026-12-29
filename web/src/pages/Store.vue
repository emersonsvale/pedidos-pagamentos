<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { api, ApiError, messageOf, type OrderDetail, type Page, type Product } from '../api';
import { brl } from '../format';
import { saveOrder } from '../storage';

const router = useRouter();
const products = ref<Product[]>([]);
const nextCursor = ref<string | null>(null);
const loading = ref(false);
const loadError = ref('');

const cart = reactive(new Map<string, { product: Product; quantity: number }>());
const customer = reactive({ name: '', email: '' });
const sending = ref(false);
const orderError = ref('');

const total = computed(() =>
  [...cart.values()].reduce((sum, i) => sum + i.product.priceCents * i.quantity, 0),
);

// A chave só muda quando o conteúdo do pedido muda. Assim, clicar de novo depois de uma queda
// de rede repete a mesma requisição e não cria um segundo pedido.
let idempotencyKey = crypto.randomUUID();
watch([cart, customer], () => (idempotencyKey = crypto.randomUUID()));

async function load(reset = false) {
  loading.value = true;
  loadError.value = '';
  try {
    const cursor = !reset && nextCursor.value ? `&cursor=${nextCursor.value}` : '';
    const page = await api<Page<Product>>('GET', `/products?limit=12${cursor}`);
    products.value = reset ? page.items : [...products.value, ...page.items];
    nextCursor.value = page.nextCursor;
  } catch (error) {
    loadError.value = messageOf(error);
  } finally {
    loading.value = false;
  }
}
onMounted(() => load(true));

function change(product: Product, delta: number) {
  const quantity = (cart.get(product.id)?.quantity ?? 0) + delta;
  if (quantity <= 0) cart.delete(product.id);
  else cart.set(product.id, { product, quantity: Math.min(quantity, 99) });
}

async function submit() {
  sending.value = true;
  orderError.value = '';
  try {
    const { order, accessToken } = await api<{ order: OrderDetail; accessToken: string }>(
      'POST',
      '/orders',
      {
        headers: { 'idempotency-key': idempotencyKey },
        body: {
          customer: { ...customer },
          items: [...cart.values()].map((i) => ({
            productId: i.product.id,
            quantity: i.quantity,
          })),
          expectedTotalCents: total.value,
        },
      },
    );
    saveOrder({
      id: order.id,
      token: accessToken,
      createdAt: order.createdAt,
      totalCents: order.totalCents,
    });
    await router.push(`/pedidos/${order.id}`);
  } catch (error) {
    orderError.value = messageOf(error);
    if (
      error instanceof ApiError &&
      ['total_mismatch', 'product_unavailable'].includes(error.code)
    ) {
      cart.clear();
      await load(true);
      orderError.value = 'Os preços ou produtos mudaram. Atualizamos a lista: monte de novo.';
    }
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <div class="store">
    <section aria-labelledby="products-title">
      <h1 id="products-title">Café e acessórios</h1>
      <p v-if="loadError" class="notice error" role="alert">
        {{ loadError }} <button class="link" @click="load(!products.length)">Tentar de novo</button>
      </p>
      <p v-else-if="loading && !products.length" role="status">Carregando produtos…</p>
      <p v-else-if="!products.length" class="notice">Nenhum produto à venda no momento.</p>
      <ul class="products">
        <li v-for="product in products" :key="product.id">
          <h2>{{ product.name }}</h2>
          <p>{{ product.description }}</p>
          <div class="row">
            <strong class="num">{{ brl(product.priceCents) }}</strong>
            <div v-if="cart.has(product.id)" class="stepper">
              <button :aria-label="`Tirar um ${product.name}`" @click="change(product, -1)">
                −
              </button>
              <span class="num" aria-live="polite">{{ cart.get(product.id)?.quantity }}</span>
              <button :aria-label="`Pôr mais um ${product.name}`" @click="change(product, 1)">
                +
              </button>
            </div>
            <button v-else class="secondary" @click="change(product, 1)">
              Adicionar<span class="sr"> {{ product.name }}</span>
            </button>
          </div>
        </li>
      </ul>
      <button v-if="nextCursor" class="secondary" :disabled="loading" @click="load()">
        Ver mais produtos
      </button>
    </section>

    <aside class="panel" aria-labelledby="cart-title">
      <h2 id="cart-title">Seu pedido</h2>
      <p v-if="orderError" class="notice error" role="alert">{{ orderError }}</p>
      <p v-if="!cart.size" class="muted">Adicione um produto para começar.</p>
      <form v-else @submit.prevent="submit">
        <ul class="lines">
          <li v-for="item in cart.values()" :key="item.product.id">
            <span>{{ item.quantity }} × {{ item.product.name }}</span>
            <span class="num">{{ brl(item.product.priceCents * item.quantity) }}</span>
          </li>
          <li class="total">
            <span>Total</span><span class="num">{{ brl(total) }}</span>
          </li>
        </ul>
        <label>
          Nome completo
          <input
            v-model.trim="customer.name"
            required
            minlength="3"
            maxlength="100"
            autocomplete="name"
          />
        </label>
        <label>
          E-mail
          <input
            v-model.trim="customer.email"
            required
            type="email"
            maxlength="200"
            autocomplete="email"
          />
        </label>
        <button class="primary" :disabled="sending">
          {{ sending ? 'Criando pedido…' : 'Fazer pedido' }}
        </button>
      </form>
    </aside>
  </div>
</template>
