import type { RouteRecordRaw, RouterScrollBehavior } from 'vue-router';

export const routes: RouteRecordRaw[] = [
  { path: '/', component: () => import('./pages/Store.vue') },
  { path: '/pedidos', component: () => import('./pages/MyOrders.vue') },
  { path: '/pedidos/:id', component: () => import('./pages/Order.vue'), props: true },
  {
    path: '/admin',
    component: () => import('./pages/admin/AdminShell.vue'),
    meta: { admin: true },
    children: [
      { path: '', component: () => import('./pages/admin/Overview.vue') },
      { path: 'pedidos', component: () => import('./pages/admin/Orders.vue') },
      { path: 'produtos', component: () => import('./pages/admin/Products.vue') },
      { path: 'clientes', component: () => import('./pages/admin/Customers.vue') },
    ],
  },
  { path: '/:rest(.*)*', redirect: '/' },
];

export const scrollBehavior: RouterScrollBehavior = (to, _from, saved) =>
  to.hash ? { el: to.hash, behavior: 'smooth' } : (saved ?? { top: 0 });
