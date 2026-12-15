// ESLint config (run with `npm run lint`). ESLint's recommended rules, which mostly catch
// real bugs such as undefined names or unreachable code, with a few exceptions below.
const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  {
    // bundled third-party libraries of the Homebridge UI page
    ignores: ['node_modules/**', 'homebridge-ui/public/js/**']
  },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: { ...globals.node }
    },
    linterOptions: {
      reportUnusedDisableDirectives: 'error'
    },
    rules: {
      'no-unused-vars': ['error', {
        // unused arguments document the signature of handlers and overridden methods
        args: 'none',
        caughtErrors: 'none',
        // the device class generator (MiotSpecClassGenerator) adds these to every device class
        varsIgnorePattern: '^(Constants|PropAccess|PropFormat|PropUnit)$'
      }],
      // flags values that are overwritten before they are read, which is often intentional here
      // (e.g. a lastError that every fallback sets)
      'no-useless-assignment': 'off'
    }
  }
];
