import js from '@eslint/js';
import vue from 'eslint-plugin-vue';
import globals from 'globals';
import ts from 'typescript-eslint';

export default ts.config(
  { ignores: ['**/dist/**', '**/coverage/**'] },
  js.configs.recommended,
  ...ts.configs.recommended,
  ...vue.configs['flat/essential'],
  { files: ['web/**'], languageOptions: { globals: globals.browser } },
  { files: ['**/*.vue'], languageOptions: { parserOptions: { parser: ts.parser } } },
  {
    rules: {
      'vue/multi-word-component-names': 'off',
      // Permite descartar um campo ao desestruturar: const { senha: _, ...resto }
      '@typescript-eslint/no-unused-vars': [
        'error',
        { varsIgnorePattern: '^_$', ignoreRestSiblings: true, argsIgnorePattern: '^_' },
      ],
    },
  },
);
