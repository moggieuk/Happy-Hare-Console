import {expect, test} from 'vitest';
import {mount} from '@vue/test-utils';
import {createPinia} from 'pinia';
import Panel from './Panel.vue';

test('the arrow beside the title shuts the panel and opens it again', async () => {
  const wrapper = mount(Panel, {attachTo: document.body, global: {plugins: [createPinia()]},
    props: {panel: 'console', name: 'Console test'}, attrs: {class: 'card'}, slots: {heading: '<h2>Console</h2>', default: '<p>lines</p>'}});
  const toggle = wrapper.get('.collapse-toggle');
  expect(wrapper.classes()).toEqual(['card']);
  expect(toggle.attributes('aria-label')).toBe('Collapse Console test');
  await toggle.trigger('click');
  expect(wrapper.classes()).toContain('collapsed');
  expect(toggle.attributes('aria-expanded')).toBe('false');
  // A class given to the element by other code is not lost when the panel is opened again
  wrapper.element.classList.add('drop-target');
  await toggle.trigger('click');
  expect(wrapper.classes()).toEqual(['card', 'drop-target']);
  wrapper.unmount();
});
