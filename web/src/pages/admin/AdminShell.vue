<script setup lang="ts">
import { onMounted, reactive } from 'vue';
import { api } from '../../api';
import { session, useAction } from '../../admin';
import MaskedInput from '../../components/MaskedInput.vue';
import { emailMask } from '../../masks';
import photo from '../../assets/hero/tall.webp';
import '../../admin.css';

const LINKS = [
  { to: '/admin', label: 'Visão geral', icon: 'M4 20V11M10 20V4M16 20v-7M22 20V8' },
  {
    to: '/admin/pedidos',
    label: 'Pedidos',
    icon: 'M6 3h14v18l-3.5-2-3.5 2-3.5-2L6 21zM10 8h6M10 12h6',
  },
  {
    to: '/admin/produtos',
    label: 'Produtos',
    icon: 'M3 8l10-5 10 5v9l-10 5-10-5zM3 8l10 5 10-5M13 13v9',
  },
  {
    to: '/admin/clientes',
    label: 'Clientes',
    icon: 'M10 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2.5 21c.5-4 3.500-6 7.500-6s7 2 7.500 6M17 4.500a4 4 0 0 1 0 7M20 15.500c2 .8 3.200 2.700 3.500 5.500',
  },
];

const { busy, error, run } = useAction();
const login = reactive({ email: '', password: '' });

onMounted(async () => {
  const ok = await run(async () => {
    await api('GET', '/admin/session');
  });
  session.value = ok ? 'in' : 'out';
});

const signIn = () =>
  run(async () => {
    await api('POST', '/admin/login', { body: { ...login } });
    login.password = '';
    session.value = 'in';
  });
const signOut = () =>
  run(async () => {
    await api('POST', '/admin/logout');
    session.value = 'out';
  });
</script>

<template>
  <p v-if="session === 'checking'" class="admin-wait" role="status">Carregando…</p>

  <main v-else-if="session === 'out'" class="login">
    <img :src="photo" alt="" />
    <form @submit.prevent="signIn">
      <p class="brand">Torra</p>
      <h1>Painel da loja</h1>
      <p v-if="error" class="notice error" role="alert">{{ error }}</p>
      <label>
        E-mail
        <MaskedInput
          v-model="login.email"
          :mask="emailMask"
          type="email"
          required
          maxlength="200"
          autocomplete="username"
        />
      </label>
      <label>
        Senha
        <input
          v-model="login.password"
          type="password"
          required
          maxlength="200"
          autocomplete="current-password"
        />
      </label>
      <button class="primary" :disabled="busy">{{ busy ? 'Entrando…' : 'Entrar' }}</button>
      <RouterLink to="/">Voltar para a loja</RouterLink>
    </form>
  </main>

  <div v-else class="admin">
    <aside class="side">
      <p class="brand">Torra</p>
      <nav aria-label="Painel">
        <RouterLink v-for="link in LINKS" :key="link.to" :to="link.to">
          <svg viewBox="0 0 26 24" aria-hidden="true"><path :d="link.icon" /></svg>
          {{ link.label }}
        </RouterLink>
      </nav>
      <div class="side-end">
        <RouterLink to="/">Ver a loja</RouterLink>
        <button :disabled="busy" @click="signOut">Sair</button>
      </div>
    </aside>
    <main>
      <p v-if="error" class="notice error" role="alert">{{ error }}</p>
      <RouterView v-slot="{ Component, route }">
        <Transition name="admin-page" mode="out-in">
          <div :key="route.path" class="admin-page"><component :is="Component" /></div>
        </Transition>
      </RouterView>
    </main>
  </div>
</template>
