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
  }
]);
