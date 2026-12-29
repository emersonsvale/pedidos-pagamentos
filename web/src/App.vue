<template>
  <header class="top">
    <RouterLink to="/" class="brand">Torra</RouterLink>
    <nav aria-label="Principal">
      <RouterLink to="/">Loja</RouterLink>
      <RouterLink to="/pedidos">Meus pedidos</RouterLink>
      <RouterLink to="/admin">Admin</RouterLink>
    </nav>
  </header>
  <main>
    <RouterView v-slot="{ Component, route }">
      <Transition name="page" mode="out-in">
        <component :is="Component" :key="route.path" />
      </Transition>
    </RouterView>
  </main>
</template>
