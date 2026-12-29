<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { useAction } from '../../admin';
import { api, type Page, type Product } from '../../api';
import MaskedInput from '../../components/MaskedInput.vue';
import SideSheet from '../../components/SideSheet.vue';
import { brl } from '../../format';
import { labelMask, moneyCents, moneyMask, skuMask } from '../../masks';
import { photoOf } from '../../photos';

const { busy, error, run } = useAction();
const products = ref<Product[]>([]);
const cursor = ref<string | null>(null);

const empty = {
  id: '',
  sku: '',
  name: '',
  description: '',
  price: '',
  coffees: '',
  active: true,
};
const form = reactive({ ...empty });
const editing = ref(false);

const load = (more = false) =>
  run(async () => {
    const after = more && cursor.value ? `&cursor=${cursor.value}` : '';
    const page = await api<Page<Product>>('GET', `/admin/products?limit=20${after}`);
    products.value = more ? [...products.value, ...page.items] : page.items;
    cursor.value = page.nextCursor;
  });
onMounted(() => load());

function edit(product?: Product) {
  error.value = '';
  Object.assign(form, empty);
  if (product) {
    const { priceCents, coffees, ...rest } = product;
    Object.assign(form, rest, {
      coffees: coffees.join('\n'),
      price: moneyMask(String(priceCents)),
    });
  }
  editing.value = true;
}

async function save() {
  const priceCents = moneyCents(form.price);
  if (priceCents < 100 || priceCents > 5_000_000) {
    error.value = 'O preço precisa ficar entre R$ 1,00 e R$ 50.000,00.';
    return;
  }
  const { id, price: _, coffees, ...rest } = form;
  const body = {
    ...rest,
    coffees: coffees
      .split('\n')
      .map((name) => name.trim())
      .filter(Boolean),
    priceCents,
  };
  const saved = await run(async () => {
    await api(id ? 'PUT' : 'POST', `/admin/products${id && `/${id}`}`, { body });
  });
  if (!saved) return;
  editing.value = false;
  await load();
}
</script>

<template>
  <div class="admin-head">
    <h1>Produtos</h1>
    <button class="primary" @click="edit()">Novo produto</button>
  </div>
  <p v-if="error && !editing" class="notice error" role="alert">{{ error }}</p>

  <section class="card">
    <p v-if="!products.length" class="muted" role="status">
      {{ busy ? 'Carregando…' : 'Nenhum produto cadastrado.' }}
    </p>
    <table v-else>
      <thead>
        <tr>
          <th>Produto</th>
          <th class="wide-only">SKU</th>
          <th class="wide-only">Na loja</th>
          <th class="n">Preço</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="p in products" :key="p.id" class="clickable" @click="edit(p)">
          <td>
            <div class="with-photo">
              <img v-if="photoOf(p.sku)" :src="photoOf(p.sku)" alt="" width="48" height="48" />
              <span v-else class="no-photo" aria-hidden="true">{{ p.name.charAt(0) }}</span>
              <button class="cell">{{ p.name }}</button>
            </div>
          </td>
          <td class="wide-only">{{ p.sku }}</td>
          <td class="wide-only">
            <span class="badge" :data-status="p.active ? 'paid' : ''">{{
              p.active ? 'À venda' : 'Fora da loja'
            }}</span>
          </td>
          <td class="n">{{ brl(p.priceCents) }}</td>
        </tr>
      </tbody>
    </table>
    <button v-if="cursor" :disabled="busy" @click="load(true)">Ver mais</button>
  </section>

  <SideSheet
    v-if="editing"
    :title="form.id ? 'Editar produto' : 'Novo produto'"
    @close="editing = false"
  >
    <form @submit.prevent="save">
      <p v-if="error" class="notice error" role="alert">{{ error }}</p>
      <label>
        Nome
        <MaskedInput v-model="form.name" :mask="labelMask" required minlength="2" maxlength="120" />
      </label>
      <label>
        SKU
        <MaskedInput
          v-model="form.sku"
          :mask="skuMask"
          required
          maxlength="40"
          placeholder="CAFE-250"
          pattern="[A-Z0-9\-]{2,40}"
          title="Letras maiúsculas, números e hífen"
        />
      </label>
      <label>
        Preço (R$)
        <MaskedInput
          v-model="form.price"
          :mask="moneyMask"
          required
          inputmode="numeric"
          maxlength="9"
          placeholder="0,00"
        />
      </label>
      <label>
        Descrição <textarea v-model="form.description" rows="3" maxlength="500" />
        <small class="num">{{ form.description.length }} de 500</small>
      </label>
      <label>
        Cafés, um por linha
        <MaskedInput
          v-model="form.coffees"
          :mask="labelMask"
          multiline
          rows="3"
          maxlength="488"
          aria-describedby="coffees-help"
        />
      </label>
      <small id="coffees-help">
        O cliente escolhe a moagem de cada um. Deixe vazio se o produto não for café.
      </small>
      <label class="check"><input v-model="form.active" type="checkbox" /> À venda na loja</label>
      <button class="primary" :disabled="busy">{{ busy ? 'Salvando…' : 'Salvar' }}</button>
    </form>
  </SideSheet>
</template>
