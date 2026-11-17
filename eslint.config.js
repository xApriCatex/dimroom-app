// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require("eslint-config-expo/flat");

module.exports = defineConfig([
  expoConfig,
  {
    // Mutation-testing copies of the app and its reports are generated, not ours to lint.
    ignores: ["dist/*", ".stryker-tmp/**", "reports/**"],
  },
  {
    files: ["jest.setup.js", "jest.global-setup.js", "test-support/**/*.js"],
    languageOptions: { globals: { jest: "readonly", require: "readonly", module: "writable", process: "readonly", __dirname: "readonly" } },
  },
  {
    // Apostrophes and quotes in on-screen text are fine in React Native.
    rules: { "react/no-unescaped-entities": "off" },
  },
  {
    // A promise nobody waits for hides failures and lets work run on before it finishes (expo-file-system's copy, move
    // and write became promises in SDK 58). APP-CHECKLIST 43d.
    files: ["src/**/*.ts", "src/**/*.tsx"],
    ignores: ["src/**/__tests__/**"],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: __dirname } },
    rules: { "@typescript-eslint/no-floating-promises": ["error", { ignoreVoid: true }] },
  }
]);
