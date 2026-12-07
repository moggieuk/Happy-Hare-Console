import {expect, test, vi} from 'vitest';
import {flushPromises, mount} from '@vue/test-utils';
import ConfirmDialog from './ConfirmDialog.vue';
import {confirmAction} from '../composables/useConfirm';

test('the action runs only when it is confirmed', async () => {
  HTMLDialogElement.prototype.showModal ??= function () {};
  const wrapper = mount(ConfirmDialog, {attachTo: document.body});
  const action = vi.fn(), cancelled = vi.fn();
  confirmAction('Reset the map?', 'Reset', action, {cancelled});
  await flushPromises();
  expect(wrapper.get('p').text()).toBe('Reset the map?');
  await wrapper.get('[value="cancel"]').trigger('click');
  expect([action.mock.calls.length, cancelled.mock.calls.length]).toEqual([0, 1]);
  expect(wrapper.find('dialog').exists()).toBe(false);
  confirmAction('Reset the map?', 'Reset', action, {cancelled});
  await flushPromises();
  await wrapper.get('[value="ok"]').trigger('click');
  expect([action.mock.calls.length, cancelled.mock.calls.length]).toEqual([1, 1]);
  wrapper.unmount();
});
