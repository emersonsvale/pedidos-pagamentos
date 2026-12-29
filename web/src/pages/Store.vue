<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { api, ApiError, messageOf, type OrderDetail, type Page, type Product } from '../api';
import BeanStage from '../components/BeanStage.vue';
import CoffeeCup from '../components/CoffeeCup.vue';
import CoffeeRitual from '../components/CoffeeRitual.vue';
import ProductCard from '../components/ProductCard.vue';
import { brl } from '../format';
import { tossBean } from '../scene/pour';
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

async function change(product: Product, delta: number, from: Element) {
  const quantity = (cart.get(product.id)?.quantity ?? 0) + delta;
  if (quantity <= 0) cart.delete(product.id);
  else cart.set(product.id, { product, quantity: Math.min(quantity, 99) });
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
      <BeanStage />
      <h1 id="hero-title" aria-label="Torra">
        <span v-for="(letter, index) in 'TORRA'" :key="index" aria-hidden="true">{{ letter }}</span>
      </h1>
      <div class="hero-copy">
        <p>Café especial e tudo o que você precisa para preparar em casa. Pague com Pix.</p>
        <a class="button primary" href="#produtos">Escolher meu café</a>
      </div>
    </section>

    <CoffeeRitual />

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
            v-for="product in products"
            :key="product.id"
            :product="product"
            :quantity="cart.get(product.id)?.quantity ?? 0"
            @change="(delta, from) => change(product, delta, from)"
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
            <li v-for="item in cart.values()" :key="item.product.id">
              <span>{{ item.quantity }} × {{ item.product.name }}</span>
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

    <a v-if="count" class="cart-pill" href="#pedido">
      Ver pedido, {{ count }} {{ count === 1 ? 'item' : 'itens' }}
      <strong class="num">{{ brl(total) }}</strong>
    </a>
  </div>
</template>
