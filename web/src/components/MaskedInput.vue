<script setup lang="ts">
import { nextTick } from 'vue';
import type { Mask } from '../masks';

const { mask, multiline = false } = defineProps<{ mask: Mask; multiline?: boolean }>();
const model = defineModel<string>({ required: true });

/** Mantém o cursor onde estava, contando a partir do fim: é o trecho que a digitação não mudou. */
function caretBefore(text: string, after: string) {
  if (text.endsWith(after)) return text.length - after.length;
  let pending = after.replace(/[^\p{L}\p{N}]/gu, '').length;
  let position = text.length;
  while (position && pending) if (/[\p{L}\p{N}]/u.test(text[--position]!)) pending--;
  return position;
}

async function onInput(event: Event) {
  // Acento montado em duas teclas: espera a letra ficar pronta.
  if (event instanceof InputEvent && event.isComposing) return;
  const field = event.target as HTMLInputElement | HTMLTextAreaElement;
  // selectionStart é null nos tipos em que o navegador não deixa mover o cursor, como e-mail.
  const caret = field.selectionStart;
  const after = caret === null ? '' : field.value.slice(caret);
  model.value = mask(field.value);
  await nextTick();
  // O modelo pode não ter mudado, e aí o Vue não apagaria o que a máscara recusou.
  if (field.value !== model.value) field.value = model.value;
  if (after) {
    const position = caretBefore(field.value, after);
    field.setSelectionRange(position, position);
  }
}
</script>

<template>
  <component
    :is="multiline ? 'textarea' : 'input'"
    :value="model"
    @input="onInput"
    @compositionend="onInput"
  />
</template>
