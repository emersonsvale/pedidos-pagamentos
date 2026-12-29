<script setup lang="ts">
import { vParallax, vReveal } from '../scene/scroll';
</script>

<template>
  <footer class="footer">
    <div v-reveal class="footer-info">
      <p class="footer-pitch">Café fresco, moído do seu jeito.</p>
      <nav aria-label="Rodapé">
        <h2>Loja</h2>
        <ul>
          <li><RouterLink to="/">Produtos</RouterLink></li>
          <li><RouterLink to="/pedidos">Meus pedidos</RouterLink></li>
          <li><RouterLink to="/admin">Área administrativa</RouterLink></li>
        </ul>
      </nav>
      <div>
        <h2>Como funciona</h2>
        <ul>
          <li>Compra sem cadastro</li>
          <li>Pagamento só por Pix</li>
          <li>Seu CPF não fica guardado</li>
        </ul>
      </div>
      <div>
        <h2>Sobre</h2>
        <p>
          A Torra é uma loja de demonstração. Os pagamentos são de teste e nenhum produto é
          entregue.
        </p>
      </div>
    </div>
    <p v-parallax class="wordmark" aria-hidden="true"><span>Torra</span></p>
  </footer>
</template>
