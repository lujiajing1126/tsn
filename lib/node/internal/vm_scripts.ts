// The scripts node:vm can run (lib/node/vm.ts). A tsn program has no JavaScript engine, so the compiler compiles the code
// it can see: a string literal given to vm.runInContext / runInNewContext / runInThisContext / new vm.Script /
// vm.createScript. src/vmscripts.rs turns each one into a function of the context's global object and generates a module
// (imported from here as "tsn:vm-scripts") that registers it under its exact text before the program runs.
export const scripts = new Map<string, (context: object) => unknown>();

export function register(code: string, run: (context: object) => unknown): void {
  scripts.set(code, run);
}
