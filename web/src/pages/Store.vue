<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  shallowRef,
  watch,
} from 'vue';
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
import CartPanel from '../components/CartPanel.vue';
import ProductDialog from '../components/ProductDialog.vue';
import ProductCard from '../components/ProductCard.vue';
import ProductShowcase from '../components/ProductShowcase.vue';
import { brl } from '../format';
import { photoOf } from '../photos';
import { tossBean } from '../scene/pour';
import { vParallax, vReveal } from '../scene/scroll';
import { saveOrder } from '../storage';
import { trackView } from '../track';
import type { CartLine } from '../components/CartPanel.vue';

const router = useRouter();
const products = ref<Product[]>([]);
const nextCursor = ref<string | null>(null);
const loading = ref(false);
const loadError = ref('');

/** Uma linha por produto e moagem. */
const cart = reactive(new Map<string, CartLine>());
const lineKey = (product: Product, grinds: Grind[] = []) => `${product.id}:${grinds}`;
const quantityOf = (product: Product) =>
  [...cart.values()].reduce((sum, i) => sum + (i.product.id === product.id ? i.quantity : 0), 0);
/** Produto com a janela aberta, e o elemento de onde o grão salta ao adicionar. */
const choosing = shallowRef<{ product: Product; from: Element }>();
function open(product: Product, from: Element) {
  choosing.value = { product, from };
  trackView(product.id);
}
const customer = reactive({ name: '', email: '' });
const sending = ref(false);
const orderError = ref('');

/** Quatro produtos com foto ganham uma tela só deles; os demais ficam na lista. */
const featured = computed(() => products.value.filter((p) => photoOf(p.sku)).slice(0, 4));

const panel = ref<HTMLElement>();
const pill = ref<HTMLElement>();
/** Com o pedido fora da tela, um atalho fixo mostra o total. */
const panelVisible = ref(false);
let observer: IntersectionObserver | undefined;
onMounted(() => {
  observer = new IntersectionObserver(([e]) => (panelVisible.value = !!e?.isIntersecting));
  observer.observe(panel.value!);
});
onBeforeUnmount(() => observer?.disconnect());

const count = computed(() => [...cart.values()].reduce((sum, i) => sum + i.quantity, 0));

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

async function change(product: Product, delta: number, from: Element, grinds: Grind[] = []) {
  const quantity = (cart.get(lineKey(product, grinds))?.quantity ?? 0) + delta;
  if (quantity <= 0) cart.delete(lineKey(product, grinds));
  else cart.set(lineKey(product, grinds), { product, grinds, quantity: Math.min(quantity, 99) });
  if (delta <= 0) return;
  trackView(product.id);
  await nextTick();
  const target = panelVisible.value ? panel.value : pill.value;
  if (target) void tossBean(from, target);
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
            grinds: i.grinds,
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
  <div>
    <section v-parallax class="hero" aria-labelledby="hero-title">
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
        <h2 id="products-title" v-reveal class="title">Leve para casa</h2>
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
            :quantity="quantityOf(product)"
            @change="(delta, from) => change(product, delta, from)"
            @choose="(from) => open(product, from)"
          />
        </ul>
        <button v-if="nextCursor" class="secondary" :disabled="loading" @click="load()">
          Ver mais produtos
        </button>
      </section>

      <aside id="pedido" ref="panel" class="cart" aria-labelledby="cart-title">
        <CartPanel
          v-model:name="customer.name"
          v-model:email="customer.email"
          :lines="[...cart.values()]"
          :count="count"
          :total="total"
          :sending="sending"
          :error="orderError"
          @change="(line, delta, from) => change(line.product, delta, from, line.grinds)"
          @submit="submit"
        />
      </aside>
    </div>

    <ProductShowcase
      :products="featured"
      :quantity-of="quantityOf"
      @add="(product, from) => change(product, 1, from)"
      @choose="open"
    />

    <ProductDialog
      v-if="choosing"
      :key="choosing.product.id"
      :product="choosing.product"
      @add="(quantity, grinds) => change(choosing!.product, quantity, choosing!.from, grinds)"
      @close="choosing = undefined"
    />

    <a v-if="count && !panelVisible" ref="pill" class="cart-pill" href="#pedido">
      Ver pedido, {{ count }} {{ count === 1 ? 'item' : 'itens' }}
      <strong class="num">{{ brl(total) }}</strong>
    </a>
  </div>
</template>
