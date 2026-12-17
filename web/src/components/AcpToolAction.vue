<template>
  <div class="act" :class="{ open }">
    <button v-if="!action.fields.length" class="btn btn-sm" :class="action.danger ? 'btn-danger' : 'btn-ghost'" :disabled="busy" @click="$emit('run', {})">{{ action.label }}</button>
    <template v-else>
      <button v-if="!open" class="btn btn-sm btn-ghost" :disabled="busy" @click="open = true">{{ action.label }}</button>
      <form v-else class="form" @submit.prevent="submit">
        <label v-for="f in action.fields" :key="f.name">
          <span>{{ f.label }}</span>
          <select v-if="f.type === 'choice'" v-model="values[f.name]" required>
            <option v-for="[v, l] in f.choices" :key="v" :value="v">{{ l }}</option>
          </select>
          <input v-else-if="f.type === 'int'" v-model="values[f.name]" type="number" step="1" :min="f.min" :max="f.max" required />
          <input v-else v-model.trim="values[f.name]" type="text" maxlength="40" required />
        </label>
        <button class="btn btn-sm" :class="action.danger ? 'btn-danger' : 'btn-primary'" :disabled="busy">{{ action.label }}</button>
        <button type="button" class="btn btn-sm btn-ghost" @click="open = false">Abbrechen</button>
      </form>
    </template>
  </div>
</template>

<script setup>
import { reactive, ref } from 'vue';

const props = defineProps({ action: { type: Object, required: true }, busy: Boolean, small: Boolean });
const emit = defineEmits(['run']);
const open = ref(false);
const values = reactive(Object.fromEntries(props.action.fields.map((f) => [f.name, f.type === 'choice' ? (f.choices[0]?.[0] ?? '') : ''])));
function submit() {
  emit('run', { ...values });
}
</script>

<style scoped>
.act.open { flex-basis: 100%; }
.form { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 0.5rem; background: var(--bg); border: 1px solid var(--border); border-radius: var(--radius); padding: 0.6rem; }
label { display: flex; flex-direction: column; gap: 0.2rem; font-size: 0.8rem; color: var(--text-2); }
select, input { background: var(--surface); color: var(--text); border: 1px solid var(--border); border-radius: var(--radius); padding: 0.4rem 0.55rem; font: inherit; min-width: 160px; }
select:focus, input:focus { outline: none; border-color: var(--accent-bright); }
</style>
