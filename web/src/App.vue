<template>
  <header class="top">
    <div class="wrap row">
      <RouterLink to="/" class="brand">Torra</RouterLink>
      <nav aria-label="Principal">
        <RouterLink to="/">Loja</RouterLink>
        <RouterLink to="/pedidos">Meus pedidos</RouterLink>
        <RouterLink to="/admin">Admin</RouterLink>
      </nav>
    </div>
  </header>
  <main class="wrap"><RouterView /></main>
</template>
