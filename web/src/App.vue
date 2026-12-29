<script setup lang="ts">
import { watch } from 'vue';
import { useRoute } from 'vue-router';
import SiteFooter from './components/SiteFooter.vue';
import WhatsappButton from './components/WhatsappButton.vue';
import { smoothScroll } from './scene/scroll';
import { HIGHLIGHTS } from './shop';

const route = useRoute();
let stopScroll = () => {};
watch(
  () => route.meta.admin,
  (admin) => {
    stopScroll();
    stopScroll = admin ? () => {} : smoothScroll();
  },
  { immediate: true },
);
</script>

<template>
  <!-- O admin é outro ambiente: não leva topo, rodapé nem atalhos da loja. -->
  <RouterView v-if="$route.meta.admin" />
  <template v-else>
    <ul class="strip">
      <li v-for="text in HIGHLIGHTS" :key="text">{{ text }}</li>
    </ul>
    <header class="top">
      <RouterLink to="/" class="brand">Torra</RouterLink>
      <nav aria-label="Principal">
        <RouterLink to="/">Loja</RouterLink>
        <RouterLink to="/pedidos">Meus pedidos</RouterLink>
      </nav>
    </header>
    <main>
      <RouterView v-slot="{ Component, route }">
        <Transition name="page" mode="out-in">
          <component :is="Component" :key="route.path" />
        </Transition>
      </RouterView>
    </main>
    <SiteFooter />
    <WhatsappButton />
  </template>
</template>
