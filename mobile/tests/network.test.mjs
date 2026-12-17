import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

// network.ts, on a phone with this storage and this connection.
function network(storage = new Map(), navigator = { onLine: true }) {
  const context = vm.createContext({
    exports: {},
    navigator,
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
  });
  const source = readFileSync(new URL("../src/network.ts", import.meta.url), "utf8");
  vm.runInContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, context);
  return { storage, navigator, ...context.exports };
}

test("offline mode is off at first, and the dot follows the phone's connection", () => {
  const app = network();
  assert.equal(app.offlineMode(), false);
  assert.equal(app.net(), "online");
  app.navigator.onLine = false;
  assert.equal(app.net(), "offline");
});

test("turned on, it holds whatever the connection, tells who listens, and is kept on the phone", () => {
  const app = network();
  let told = 0;
  app.onOfflineMode(() => (told += 1));
  app.setOfflineMode(true);
  assert.equal(app.net(), "held");
  app.navigator.onLine = false;
  assert.equal(app.net(), "held");
  assert.equal(told, 1);
  // The app opened again: still on.
  const again = network(app.storage);
  assert.equal(again.offlineMode(), true);
  again.setOfflineMode(false);
  assert.equal(again.net(), "online");
  assert.equal(network(app.storage).offlineMode(), false);
});

test("with storage blocked it still works, for the visit", () => {
  const context = vm.createContext({ exports: {}, navigator: { onLine: true }, localStorage: { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } } });
  const source = readFileSync(new URL("../src/network.ts", import.meta.url), "utf8");
  vm.runInContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, context);
  assert.equal(context.exports.offlineMode(), false);
  context.exports.setOfflineMode(true);
  assert.equal(context.exports.net(), "held");
});
