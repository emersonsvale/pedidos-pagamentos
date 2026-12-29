import { createApp } from 'vue';
import { createRouter, createWebHistory } from 'vue-router';
import App from './App.vue';
import { routes, scrollBehavior } from './routes';
import '@fontsource-variable/anybody/standard.css';
import '@fontsource-variable/instrument-sans';
import './style.css';

const router = createRouter({ history: createWebHistory(), scrollBehavior, routes });

createApp(App).use(router).mount('#app');
