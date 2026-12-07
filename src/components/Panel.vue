<script setup lang="ts">
// A panel of the page: placed and sized as the layout says, and opened and shut by the arrow beside its title.
import {computed, onBeforeUnmount, onMounted, ref, watchEffect} from 'vue';
import {useUi} from '../stores/ui';

defineOptions({inheritAttrs: false});
const props = withDefaults(defineProps<{
  panel: string;
  name: string;
  tag?: string;
  collapsible?: boolean;
  startCollapsed?: boolean;
  headingClass?: string;
}>(), {tag: 'div', collapsible: true, startCollapsed: false, headingClass: 'panel-heading'});

const ui = useUi();
const root = ref<HTMLElement | null>(null);
const {entry, remove} = ui.register({panel: props.panel, name: props.name, startCollapsed: props.startCollapsed, present: true, drawer: false});
const collapsed = computed(() => props.collapsible && ui.collapsed(entry));

// Panels not yet components of their own are hidden, and the library made a drawer, by code that reaches for the
// element: its classes are set one at a time so that theirs are left alone, and what they do to it is watched
let watcher: MutationObserver | null = null;
function look() {
  entry.present = !root.value!.hidden;
  entry.drawer = root.value!.classList.contains('library-drawer');
}
onMounted(() => {
  look();
  watcher = new MutationObserver(look);
  watcher.observe(root.value!, {attributes: true, attributeFilter: ['hidden', 'class']});
  watchEffect(() => {
    root.value?.classList.toggle('collapsed', collapsed.value);
    root.value?.classList.toggle('half', ui.half(props.panel));
  });
});
onBeforeUnmount(() => { watcher?.disconnect(); remove(); });
defineExpose({expand: () => ui.expand(entry), toggle: () => ui.toggle(entry), collapsed});
</script>

<template>
  <component :is="tag" ref="root" v-bind="$attrs" :data-panel="panel" :style="{order: ui.order(panel)}">
    <div class="heading" :class="headingClass">
      <button v-if="collapsible" type="button" class="collapse-toggle" :aria-expanded="!collapsed"
        :aria-label="(collapsed ? 'Expand ' : 'Collapse ') + name" @click="ui.toggle(entry)">
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      <slot name="heading" />
    </div>
    <slot />
  </component>
</template>
