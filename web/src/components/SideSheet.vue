<script setup lang="ts">
import { onMounted, ref } from 'vue';

defineProps<{ title: string }>();
defineEmits<{ close: [] }>();

const dialog = ref<HTMLDialogElement>();
onMounted(() => dialog.value!.showModal());
</script>

<template>
  <dialog
    ref="dialog"
    class="sheet"
    aria-labelledby="sheet-title"
    autofocus
    @close="$emit('close')"
    @click.self="dialog!.close()"
  >
    <div>
      <div class="row">
        <h2 id="sheet-title">{{ title }}</h2>
        <button type="button" class="close" aria-label="Fechar" @click="dialog!.close()">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4 16 16M16 4 4 16" /></svg>
        </button>
      </div>
      <slot />
    </div>
  </dialog>
</template>
