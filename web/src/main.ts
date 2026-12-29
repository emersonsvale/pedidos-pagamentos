import { createApp } from 'vue';
import { createRouter, createWebHistory } from 'vue-router';
import App from './App.vue';
import '@fontsource-variable/anybody/standard.css';
import '@fontsource-variable/instrument-sans';
import './style.css';

const router = createRouter({
  history: createWebHistory(),
  scrollBehavior: (to, _from, saved) =>
    to.hash ? { el: to.hash, behavior: 'smooth' } : (saved ?? { top: 0 }),
  routes: [
    { path: '/', component: () => import('./pages/Store.vue') },
    { path: '/pedidos', component: () => import('./pages/MyOrders.vue') },
    { path: '/pedidos/:id', component: () => import('./pages/Order.vue'), props: true },
    { path: '/admin', component: () => import('./pages/Admin.vue') },
    { path: '/:rest(.*)*', redirect: '/' },
  ],
});

createApp(App).use(router).mount('#app');
