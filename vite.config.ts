/*
 * Happy Hare Console
 * Vite configuration
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: How the site is built and how the component tests run
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { defineConfig } from 'vitest/config'
import { loadEnv, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'

const NOTICE =
  '/*! Happy Hare Console. Copyright (C) 2022-2026 moggieuk#6538 (discord), moggieuk@hotmail.com. GNU GPLv3. */\n'
// The comments are stripped from what is built, so the script and the style sheet are given the notice back
const notice = (): Plugin => ({
  name: 'console-notice',
  generateBundle(_, bundle) {
    for (const file of Object.values(bundle)) {
      if (file.type === 'chunk') file.code = NOTICE + file.code
      else if (file.fileName.endsWith('.css')) file.source = NOTICE + file.source
    }
  },
})

// The built site is served at / by nginx and under /sim/console/ by the Happy Hare simulator, which serves only
// flat index.html, *.js and *.css: every URL is relative and nothing is put in a folder
// A release is built with its version (make zip); any other build has none
export default defineConfig(({ mode }) => ({
  base: './',
  define: { __CONSOLE_VERSION__: JSON.stringify(loadEnv(mode, '.', 'CONSOLE_').CONSOLE_VERSION || '') },
  plugins: [vue(), notice()],
  build: { assetsDir: '', target: 'es2022', chunkSizeWarningLimit: 800 },
  server: { host: '127.0.0.1', port: 8000 },
  preview: { host: '127.0.0.1', port: 8000 },
  test: { environment: 'jsdom', include: ['src/**/*.spec.ts'] },
}))
