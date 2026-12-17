import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

// kept.ts, with a clock of its own (`app.clock.now`, in ms).
function kept() {
  const clock = { now: 0 };
  const context = vm.createContext({ exports: {}, Date: { now: () => clock.now }, Promise });
  const source = readFileSync(new URL("../src/kept.ts", import.meta.url), "utf8");
  vm.runInContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, context);
  return { clock, ...context.exports };
}

// A server that answers 1, 2, 3..., each when `answer()` lets it (or
// refuses it, with `failure`); `asked`: how many times.
function server() {
  const waiting = [];
  const s = {
    asked: 0,
    load: () => new Promise((resolve, reject) => {
      const n = (s.asked += 1);
      waiting.push((failure) => (failure ? reject(failure) : resolve(n)));
    }),
    async answer(failure) {
      waiting.shift()(failure);
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
  };
  return s;
}

// What `load` gives once the server has answered.
async function answered(s, reading) {
  await s.answer();
  return reading;
}

test("a copy under a minute old is the answer; an older one is loaded again", async () => {
  const app = kept();
  const s = server();
  assert.equal(await answered(s, app.keptGet("/a", s.load)), 1);
  app.clock.now = 59_000;
  assert.equal(await app.keptGet("/a", s.load), 1);
  app.clock.now = 61_000;
  assert.equal(await answered(s, app.keptGet("/a", s.load)), 2);
  assert.equal(s.asked, 2);
});

test("an old copy is given at once to who takes it, and renewed behind, once", async () => {
  const app = kept();
  const s = server();
  const told = [];
  app.onRenewed((url, failure) => told.push([url, failure]));
  await answered(s, app.keptGet("/a", s.load));
  app.clock.now = 61_000;
  // The server hasn't answered again: the old copy, twice, and one request.
  assert.equal(await app.keptGet("/a", s.load, true), 1);
  assert.equal(await app.keptGet("/a", s.load, true), 1);
  assert.equal(s.asked, 2);
  assert.deepEqual(told, []);
  await s.answer();
  assert.deepEqual(told, [["/a", undefined]]);
  // The renewed copy is the answer from then on, for a minute.
  assert.equal(await app.keptGet("/a", s.load, true), 2);
  assert.equal(await app.keptGet("/a", s.load), 2);
  assert.equal(s.asked, 2);
});

test("with no copy, even who takes an old one waits for the server", async () => {
  const app = kept();
  const s = server();
  assert.equal(await answered(s, app.keptGet("/a", s.load, true)), 1);
  assert.equal(s.asked, 1);
});

test("a renewal that fails leaves the copy, says why, and is tried again", async () => {
  const app = kept();
  const s = server();
  const told = [];
  app.onRenewed((url, failure) => told.push([url, failure]));
  await answered(s, app.keptGet("/a", s.load));
  app.clock.now = 61_000;
  const offline = new Error("offline");
  assert.equal(await app.keptGet("/a", s.load, true), 1);
  await s.answer(offline);
  assert.deepEqual(told, [["/a", offline]]);
  assert.equal(await app.keptGet("/a", s.load, true), 1);
  await s.answer();
  assert.equal(await app.keptGet("/a", s.load, true), 3);
});

test("a copy dropped while it was renewed isn't put back", async () => {
  const app = kept();
  const s = server();
  const told = [];
  app.onRenewed((url) => told.push(url));
  await answered(s, app.keptGet("/a", s.load));
  app.clock.now = 61_000;
  await app.keptGet("/a", s.load, true); // asks behind: answer 2, from before the change
  app.drop("/a");
  await s.answer();
  assert.deepEqual(told, []);
  assert.equal(await answered(s, app.keptGet("/a", s.load, true)), 3);
});

test("a failure isn't kept", async () => {
  const app = kept();
  const s = server();
  const reading = app.keptGet("/a", s.load);
  const refused = assert.rejects(reading);
  await s.answer(new Error("down"));
  await refused;
  assert.equal(await answered(s, app.keptGet("/a", s.load)), 2);
});
