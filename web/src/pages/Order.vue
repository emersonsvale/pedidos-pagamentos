<script setup lang="ts">
import QRCode from 'qrcode';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { api, ApiError, messageOf, type OrderDetail } from '../api';
import MaskedInput from '../components/MaskedInput.vue';
import OrderInfo from '../components/OrderInfo.vue';
import { statusLabel } from '../format';
import { cpfMask, isValidCpf } from '../masks';
import { pourOverScreen } from '../scene/pour';
import { savedOrders } from '../storage';

const props = defineProps<{ id: string }>();
const POLL_MS = 3000;

const headers = { 'x-order-token': savedOrders().find((o) => o.id === props.id)?.token ?? '' };
const order = ref<OrderDetail>();
const loadError = ref('');
const cpf = ref('');
const cpfComplete = computed(() => cpf.value.length === 14);
const cpfWrong = computed(() => cpfComplete.value && !isValidCpf(cpf.value));
const paying = ref(false);
const payError = ref('');
const copied = ref(false);
const qrImage = ref('');
let timer: number | undefined;

const payment = computed(() => order.value?.payments[0]);
const qrCode = computed(() => (payment.value?.status === 'pending' ? payment.value.qrCode : null));
const waiting = computed(() => order.value?.status === 'awaiting_payment');

const STEPS = ['Pedido feito', 'Pix gerado', 'Pago'];
const step = computed(() => (order.value?.status === 'paid' ? 2 : qrCode.value ? 1 : 0));

watch(qrCode, async (code) => {
  copied.value = false;
  qrImage.value = code ? await QRCode.toDataURL(code, { width: 440, margin: 1 }) : '';
});

async function refresh() {
  clearTimeout(timer);
  try {
    const next = await api<OrderDetail>('GET', `/orders/${props.id}`, { headers });
    // A troca para "pago" acontece com a tela coberta de café.
    if (order.value && waiting.value && next.status === 'paid') {
      pourOverScreen(() => (order.value = next));
      return;
    }
    order.value = next;
    loadError.value = '';
  } catch (error) {
    loadError.value =
      error instanceof ApiError && error.status === 404
        ? 'Não encontramos este pedido neste navegador.'
        : messageOf(error);
  }
  const lost = !order.value && loadError.value;
  if (!lost && waiting.value && payment.value) timer = window.setTimeout(refresh, POLL_MS);
}
onMounted(refresh);
onUnmounted(() => clearTimeout(timer));

async function pay() {
  if (!isValidCpf(cpf.value)) return;
  paying.value = true;
  payError.value = '';
  try {
    order.value = await api<OrderDetail>('POST', `/orders/${props.id}/payments`, {
      headers,
      body: { cpf: cpf.value },
    });
    cpf.value = '';
  } catch (error) {
    payError.value = messageOf(error);
  } finally {
    paying.value = false;
    await refresh();
  }
}

async function copy() {
  if (!qrCode.value) return;
  try {
    await navigator.clipboard.writeText(qrCode.value);
    copied.value = true;
  } catch {
    payError.value = 'O navegador não deixou copiar. Selecione o código e copie.';
  }
}
</script>

<template>
  <div class="wrap page">
    <p v-if="loadError" class="notice error" role="alert">
      {{ loadError }} <button class="link" @click="refresh">Tentar de novo</button>
    </p>
    <p v-if="!order && !loadError" role="status">Carregando pedido…</p>

    <template v-if="order">
      <div class="status" :data-status="order.status">
        <h1 role="status">{{ statusLabel(order.status) }}</h1>
        <ol v-if="order.status !== 'refunded'" class="steps">
          <li
            v-for="(label, i) in STEPS"
            :key="label"
            :aria-current="i === step ? 'step' : undefined"
            :class="{ done: i <= step }"
          >
            {{ label }}
          </li>
        </ol>
      </div>
      <div class="order">
        <section class="panel" aria-label="Pagamento">
          <template v-if="order.status === 'paid'">
            <h2>Pagamento confirmado</h2>
            <p>Obrigado, {{ order.customerName }}. Recebemos o seu Pix.</p>
          </template>
          <template v-else-if="order.status === 'refunded'">
            <h2>Pagamento devolvido</h2>
            <p>O valor deste pedido foi reembolsado.</p>
          </template>
          <template v-else-if="qrCode">
            <h2>Pague com Pix</h2>
            <img
              v-if="qrImage"
              :src="qrImage"
              alt="QR code do Pix"
              class="qr"
              width="220"
              height="220"
            />
            <label>
              Pix copia e cola
              <textarea readonly rows="2" :value="qrCode" />
            </label>
            <button class="primary" @click="copy">
              {{ copied ? 'Código copiado' : 'Copiar código' }}
            </button>
            <p v-if="payment?.payUrl">
              <a :href="payment.payUrl" target="_blank" rel="noopener noreferrer">
                Abrir página de pagamento
              </a>
            </p>
            <p class="muted">Esta tela muda sozinha quando o pagamento cair.</p>
          </template>
          <p v-else-if="payment?.status === 'creating'" role="status">Gerando o seu Pix…</p>
          <form v-else @submit.prevent="pay">
            <h2>Pagar com Pix</h2>
            <p v-if="payment && !payError" class="notice">{{ statusLabel(payment.status) }}.</p>
            <label>
              CPF de quem vai pagar
              <MaskedInput
                v-model="cpf"
                :mask="cpfMask"
                required
                inputmode="numeric"
                autocomplete="off"
                placeholder="000.000.000-00"
                minlength="14"
                maxlength="14"
                pattern="\d{3}\.\d{3}\.\d{3}-\d{2}"
                title="Digite os 11 números do CPF"
                aria-describedby="cpf-error cpf-help"
                :aria-invalid="cpfWrong"
              />
            </label>
            <p id="cpf-error" class="field-error" role="alert">
              {{ cpfWrong ? 'Este CPF não existe. Confira os números.' : '' }}
            </p>
            <p id="cpf-help" class="muted">
              O provedor de pagamento exige. Nós não guardamos. Para testar: 110.323.418-82.
            </p>
            <button class="primary" :disabled="paying || !cpfComplete || cpfWrong">
              {{ paying ? 'Gerando Pix…' : payment ? 'Gerar novo Pix' : 'Gerar Pix' }}
            </button>
          </form>
          <p v-if="payError" class="notice error" role="alert">{{ payError }}</p>
        </section>
        <section class="panel" aria-label="Detalhes"><OrderInfo :order="order" /></section>
      </div>
    </template>
  </div>
</template>
