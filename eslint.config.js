/*
 * Happy Hare Console
 * ESLint configuration
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The lint rules for the JavaScript, TypeScript and Vue files, and the few that are off
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import js from '@eslint/js'
import prettier from 'eslint-config-prettier'
import vue from 'eslint-plugin-vue'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['dist/', 'src/fixtures/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...vue.configs['flat/recommended'],
  {
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
      parserOptions: { parser: tseslint.parser },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { ignoreRestSiblings: true }],
      // Layout is Prettier's
      'vue/first-attribute-linebreak': 'off',
      'vue/multi-word-component-names': 'off',
      // Every v-html here is markup the core modules build, with the values in it escaped
      'vue/no-v-html': 'off',
      // The page's text is asked for by key: see src/locales/en.json
      'vue/no-bare-strings-in-template': [
        'error',
        {
          allowlist: [
            '(',
            ')',
            ',',
            '.',
            '&',
            '+',
            '-',
            '=',
            '*',
            '/',
            '#',
            '%',
            '!',
            '?',
            ':',
            '·',
            '×',
            '→',
            '°',
            'Happy Hare Console',
            'TD-1',
            // The glyph of a notice, and the digit drawn in a button
            '/^[i1]$/',
          ],
          attributes: {
            '/.+/': [
              'title',
              'aria-label',
              'aria-description',
              'placeholder',
              'data-tooltip',
              'data-short',
              'alt',
              'label',
            ],
            Panel: ['name'],
          },
        },
      ],
    },
  },
  {
    files: ['**/*.ts', '**/*.vue'],
    rules: {
      // TypeScript reports these itself
      'no-undef': 'off',
    },
  },
  prettier,
)
