import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', '.private-vault/**/*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
