// Test-only transpilation with the already locked TypeScript toolchain.
const ts = require('typescript');
module.exports = function (source) {
  if (this.resourcePath.endsWith('.css')) return 'export default {};';
  return ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
};
