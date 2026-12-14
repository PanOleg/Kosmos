import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', '.playwright-mcp/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['packages/sim/src/**/*.ts'],
    rules: {
      // Детермінізм: у симуляції лише rng із сідом і крок симуляції.
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'Use sim rng' },
        { object: 'Date', property: 'now', message: 'Use sim tick' },
        { object: 'performance', property: 'now', message: 'Use sim tick' },
        // Пункт 2-02: рушії браузерів рахують ці функції по-різному — лише власні з math.ts.
        ...[
          'sin',
          'cos',
          'tan',
          'atan',
          'atan2',
          'asin',
          'acos',
          'exp',
          'log',
          'pow',
          'hypot',
          'cbrt',
        ].map((property) => ({
          object: 'Math',
          property,
          message: 'Use deterministic math from math.ts',
        })),
      ],
      'no-restricted-syntax': [
        'error',
        { selector: "BinaryExpression[operator='**']", message: 'Use sq() from math.ts' },
        { selector: "AssignmentExpression[operator='**=']", message: 'Use sq() from math.ts' },
      ],
    },
  },
  {
    // Власна математика сама не користується забороненим, але описує його в коментарях.
    files: ['packages/sim/src/math.ts'],
    rules: { 'no-restricted-properties': 'off' },
  },
  {
    // Серверні функції Vercel: Node, а не браузер.
    files: ['api/**/*.js'],
    languageOptions: { globals: { console: 'readonly', URL: 'readonly' } },
  },
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
);
