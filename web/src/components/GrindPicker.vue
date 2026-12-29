<script setup lang="ts">
import { useId } from 'vue';
import type { Grind } from '../api';
import { GRINDS } from '../format';
import GrindIcon from './GrindIcon.vue';

const model = defineModel<Grind>({ required: true });
const name = useId();
</script>

<template>
  <fieldset class="grind">
    <legend>Como você quer a moagem?</legend>
    <label v-for="g in GRINDS" :key="g.value">
      <input v-model="model" class="sr" type="radio" :name="name" :value="g.value" />
      <GrindIcon :grind="g.value" />
      <span>
        <strong>{{ g.option }}</strong> <small>{{ g.use }}</small>
      </span>
    </label>
  </fieldset>
</template>
