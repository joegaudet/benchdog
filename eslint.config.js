import js from '@eslint/js'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/*.d.ts',
      // Generated Prisma clients for the tests.
      '**/tests/.generated/**',
      '.claude/**',
      'docs/**',
      // Ruby and Python have their own linters (RuboCop, Ruff).
      'ruby/**',
      'python/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // Tests and build tools are outside the publishable projects on purpose, so type-aware
    // lint uses a project that includes them.
    files: [
      '*.config.ts',
      'eslint.config.js',
      'packages/*/tsup.config.ts',
      'packages/*/vitest.config.ts',
      'packages/*/vitest.*.config.ts',
      'packages/*/scripts/*.mjs',
      'packages/store-tests/src/**/*.ts',
      'packages/*/tests/**/*.ts',
      'scripts/*.mjs',
    ],
    languageOptions: {
      parserOptions: {
        projectService: false,
        project: './tsconfig.tools.json',
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ['scripts/*.mjs', 'packages/*/scripts/*.mjs'],
    languageOptions: {
      globals: { console: 'readonly', fetch: 'readonly', process: 'readonly' },
    },
  },
)
