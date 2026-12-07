/* Copyright (C) 2022-2026 Paul Morgan. GPLv3. */
import {createApp} from 'vue';
import {createPinia} from 'pinia';
import App from './App.vue';
import './styles/style.css';

createApp(App).use(createPinia()).mount('#app');
