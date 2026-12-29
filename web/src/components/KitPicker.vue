<script setup lang="ts">
import { useId } from 'vue';
import type { Grind } from '../api';
import { GRINDS } from '../format';
import GrindIcon from './GrindIcon.vue';

/** Uma moagem para cada café do kit, na mesma ordem de `coffees`. */
const model = defineModel<Grind[]>({ required: true });
defineProps<{ coffees: string[] }>();

const id = useId();
const useOf = (grind: Grind) => GRINDS.find((g) => g.value === grind)!;
const set = (index: number, grind: Grind) => (model.value = model.value.with(index, grind));
const repeatFirst = () => (model.value = model.value.map(() => model.value[0]!));
</script>

<template>
  <div class="kit">
    <p>Escolha a moagem de cada café</p>
    <fieldset v-for="(coffee, index) in coffees" :key="coffee">
      <legend>{{ coffee }}</legend>
      <div class="kit-options">
        <label v-for="g in GRINDS" :key="g.value" :title="`${g.option}: ${g.use}`">
          <input
            class="sr"
            type="radio"
            :name="`${id}-${index}`"
            :value="g.value"
            :checked="model[index] === g.value"
            @change="set(index, g.value)"
          />
          <GrindIcon :grind="g.value" />
          <span class="sr">{{ g.option }}</span>
        </label>
      </div>
      <small aria-hidden="true">
        <b>{{ useOf(model[index]!).option }}</b><br />{{ useOf(model[index]!).use }}
      </small>
    </fieldset>
    <button type="button" class="link" @click="repeatFirst">
      Usar a moagem do primeiro em todos
    </button>
  </div>
</template>
