import { defineConfig } from 'vitest/config'
import { loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'

// The built site is served at / by nginx and under /sim/console/ by the Happy Hare simulator, which serves only
// flat index.html, *.js and *.css: every URL is relative and nothing is put in a folder
// A release is built with its version (make zip); any other build has none
export default defineConfig(({ mode }) => ({
  base: './',
  define: { __CONSOLE_VERSION__: JSON.stringify(loadEnv(mode, '.', 'CONSOLE_').CONSOLE_VERSION || '') },
  plugins: [vue()],
  build: { assetsDir: '', target: 'es2022', chunkSizeWarningLimit: 800 },
  server: { host: '127.0.0.1', port: 8000 },
  preview: { host: '127.0.0.1', port: 8000 },
  test: { environment: 'jsdom', include: ['src/**/*.spec.ts'] },
}))
