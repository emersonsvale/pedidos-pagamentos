<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import {
  api,
  ApiError,
  messageOf,
  type Grind,
  type OrderDetail,
  type Page,
  type Product,
} from '../api';
import heroWide from '../assets/hero/wide.webp';
import heroTall from '../assets/hero/tall.webp';
import CoffeeCup from '../components/CoffeeCup.vue';
import CoffeeRitual from '../components/CoffeeRitual.vue';
import ProductCard from '../components/ProductCard.vue';
import { brl, itemName } from '../format';
import { tossBean } from '../scene/pour';
import { saveOrder } from '../storage';

const router = useRouter();
const products = ref<Product[]>([]);
const nextCursor = ref<string | null>(null);
const loading = ref(false);
const loadError = ref('');

interface Line {
  product: Product;
  grind?: Grind;
  quantity: number;
}
/** Uma linha por produto e moagem. */
const cart = reactive(new Map<string, Line>());
const lineKey = (product: Product, grind?: Grind) => `${product.id}:${grind ?? ''}`;
const quantityOf = (product: Product, grind?: Grind) =>
  cart.get(lineKey(product, grind))?.quantity ?? 0;
const customer = reactive({ name: '', email: '' });
const sending = ref(false);
const orderError = ref('');

const cup = ref<HTMLElement>();
/** Quantos itens já "caíram" na xícara: o nível só sobe quando o grão chega. */
const landed = ref(0);
const count = computed(() => [...cart.values()].reduce((sum, i) => sum + i.quantity, 0));
const level = computed(() => (landed.value ? 1 - 0.72 ** landed.value : 0));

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

async function change(product: Product, delta: number, from: Element, grind?: Grind) {
  const quantity = quantityOf(product, grind) + delta;
  if (quantity <= 0) cart.delete(lineKey(product, grind));
  else cart.set(lineKey(product, grind), { product, grind, quantity: Math.min(quantity, 99) });
  if (delta > 0 && cup.value) await tossBean(from, cup.value);
  landed.value = count.value;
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
            grind: i.grind,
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
      landed.value = 0;
      await load(true);
      orderError.value = 'Os preços ou produtos mudaram. Atualizamos a lista: monte de novo.';
    }
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <div>
    <section class="hero" aria-labelledby="hero-title">
      <picture>
        <source media="(max-width: 48rem) and (orientation: portrait)" :srcset="heroTall" />
        <img :src="heroWide" alt="" fetchpriority="high" />
      </picture>
      <div class="hero-copy">
        <h1 id="hero-title">
          <span>Café bom</span> <span>começa no</span> <span>grão certo</span>
        </h1>
        <p>Escolha o café e a moagem. Sem cadastro, pago no Pix.</p>
        <a class="button primary" href="#produtos">Escolher meu café</a>
      </div>
    </section>

    <div id="produtos" class="store wrap">
      <section aria-labelledby="products-title">
        <h2 id="products-title" class="title">Leve para casa</h2>
        <p v-if="loadError" class="notice error" role="alert">
          {{ loadError }}
          <button class="link" @click="load(!products.length)">Tentar de novo</button>
        </p>
        <p v-else-if="loading && !products.length" role="status">Carregando produtos…</p>
        <p v-else-if="!products.length" class="notice">Nenhum produto à venda no momento.</p>
        <ul class="products">
          <ProductCard
            v-for="(product, index) in products"
            :key="product.id"
            :style="{ '--order': index }"
            :product="product"
            :quantity-of="(grind) => quantityOf(product, grind)"
            @change="(delta, from, grind) => change(product, delta, from, grind)"
          />
        </ul>
        <button v-if="nextCursor" class="secondary" :disabled="loading" @click="load()">
          Ver mais produtos
        </button>
      </section>

      <aside id="pedido" class="cart" aria-labelledby="cart-title">
        <div ref="cup"><CoffeeCup :level="level" /></div>
        <h2 id="cart-title">Seu pedido</h2>
        <p v-if="orderError" class="notice error" role="alert">{{ orderError }}</p>
        <p v-if="!cart.size">A xícara está vazia. Adicione um produto para começar a encher.</p>
        <form v-else @submit.prevent="submit">
          <TransitionGroup tag="ul" name="line" class="lines">
            <li v-for="[key, item] in cart" :key="key">
              <span>{{ item.quantity }} × {{ itemName(item.product.name, item.grind) }}</span>
              <span class="num">{{ brl(item.product.priceCents * item.quantity) }}</span>
            </li>
          </TransitionGroup>
          <p class="sum">
            <span>Total</span><strong :key="total" class="num pop">{{ brl(total) }}</strong>
          </p>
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

    <CoffeeRitual />

    <a v-if="count" class="cart-pill" href="#pedido">
      Ver pedido, {{ count }} {{ count === 1 ? 'item' : 'itens' }}
      <strong class="num">{{ brl(total) }}</strong>
    </a>
  </div>
</template>
