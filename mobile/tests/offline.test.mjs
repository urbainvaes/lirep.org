import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const origin = "https://lirep.test";

// `storage`: shared by two of them, they are two tabs of one browser.
function outbox(storage = new Map(), user = "alice") {
  const listeners = {};
  const context = vm.createContext({
    exports: {},
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
    window: { addEventListener: (name, fn) => { listeners[name] = fn; } },
  });
  const source = readFileSync(new URL("../src/outbox.ts", import.meta.url), "utf8");
  vm.runInContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, context);
  // As main.ts does once the server has said who is signed in.
  if (user) context.exports.setUser(user);
  return { context, listeners, storage, ...context.exports };
}

test("empty startup flush does not prevent later offline/reconnect sync", async () => {
  const box = outbox();
  await box.flush();
  box.context.fetch = async () => { throw new Error("offline"); };
  assert.equal((await box.send("/attempt", { correct: true })).status, "offline");
  let sent = 0;
  box.context.fetch = async () => {
    sent += 1;
    return Response.json({});
  };
  box.listeners.online();
  await box.flush();
  assert.equal(sent, 1);
  assert.equal(box.storage.get("lirep-m-outbox"), "[]");
  // Another empty completion must release the lock too.
  await box.flush();
  box.context.fetch = async () => { throw new Error("offline"); };
  await box.send("/attempt", {});
  box.context.fetch = async () => { sent += 1; return Response.json({}); };
  await Promise.all([box.flush(), box.flush()]);
  assert.equal(sent, 2);
});

test("held (offline mode), nothing is sent and it waits; let go, it goes out", async () => {
  const box = outbox();
  let sent = 0;
  box.context.fetch = async () => {
    sent += 1;
    return Response.json({});
  };
  box.hold(true);
  assert.equal((await box.send("/attempt", { nodeId: 1, correct: true })).status, "offline");
  assert.equal((await box.send("/attempt", { nodeId: 2, correct: false })).status, "offline");
  // Not even when the phone says the connection is back.
  box.listeners.online();
  await box.flush();
  assert.equal(sent, 0);
  assert.equal(JSON.parse(box.storage.get("lirep-m-outbox")).length, 2);
  box.hold(false);
  await box.flush();
  assert.equal(sent, 2);
  assert.equal(box.storage.get("lirep-m-outbox"), "[]");
});

test("what is sent again carries the same id, so the server counts it once", async () => {
  const box = outbox();
  const bodies = [];
  // The server gets it, but its reply is lost: twice.
  box.context.fetch = async (url, init) => {
    bodies.push(JSON.parse(init.body));
    throw new Error("reply lost");
  };
  assert.equal((await box.send("/attempt", { nodeId: 1, correct: true })).status, "offline");
  await box.flush();
  box.context.fetch = async (url, init) => {
    bodies.push(JSON.parse(init.body));
    return Response.json({});
  };
  await box.flush();
  assert.equal(bodies.length, 3);
  assert.match(bodies[0].eventId, /^[A-Za-z0-9_-]{8,64}$/);
  assert.deepEqual(bodies.map((b) => b.eventId), Array(3).fill(bodies[0].eventId));
  assert.equal(box.storage.get("lirep-m-outbox"), "[]");
  // Another answer has another id.
  await box.send("/attempt", { nodeId: 1, correct: true });
  assert.notEqual(bodies[3].eventId, bodies[0].eventId);
});

test("two tabs sending what waits don't drop what neither has sent", async () => {
  const storage = new Map();
  const [a, b] = [outbox(storage), outbox(storage)];
  a.context.fetch = async () => { throw new Error("offline"); };
  await a.send("/attempt", { nodeId: 1 });
  await a.send("/attempt", { nodeId: 2 });
  // Both tabs send the first; the second tab's reply comes after the first
  // tab has already taken it out of what waits.
  const received = [];
  let releaseB;
  a.context.fetch = async (url, init) => { received.push(JSON.parse(init.body).nodeId); return Response.json({}); };
  b.context.fetch = async (url, init) => {
    const nodeId = JSON.parse(init.body).nodeId;
    if (nodeId === 1) await new Promise((resolve) => (releaseB = resolve));
    received.push(nodeId);
    return Response.json({});
  };
  const flushB = b.flush();
  await new Promise((resolve) => setTimeout(resolve, 5));
  // Tab A sends the first only, then stops (its connection drops).
  const sendA = a.context.fetch;
  a.context.fetch = async (url, init) => {
    if (JSON.parse(init.body).nodeId === 2) throw new Error("offline");
    return sendA(url, init);
  };
  await a.flush();
  assert.deepEqual(JSON.parse(storage.get("lirep-m-outbox")).map((item) => item.body.nodeId), [2]);
  releaseB();
  await flushB;
  // The second answer was sent by tab B, once it had its turn: not lost.
  assert.ok(received.includes(2), `received ${received}`);
  assert.equal(storage.get("lirep-m-outbox"), "[]");
});

function worker() {
  const stores = new Map();
  const listeners = {};
  const key = (request) => typeof request === "string" ? new URL(request, origin).href : request.url;
  const caches = {
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
    open: async (name) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const entries = stores.get(name);
      return {
        match: async (request) => entries.get(key(request))?.clone(),
        put: async (request, response) => { entries.set(key(request), response.clone()); },
        delete: async (request) => entries.delete(key(request)),
      };
    },
  };
  const context = vm.createContext({
    URL, Response, caches,
    setTimeout: (fn, ms) => setTimeout(fn, ms).unref(),
    self: {
      location: { origin },
      addEventListener: (name, fn) => { listeners[name] = fn; },
      clients: { claim: async () => {} },
    },
  });
  vm.runInContext(readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"), context);
  async function request(path) {
    let response;
    const background = [];
    listeners.fetch({
      request: new Request(origin + path),
      respondWith: (promise) => { response = promise; },
      waitUntil: (promise) => { background.push(promise); },
    });
    const result = await response;
    await Promise.all(background);
    return result;
  }
  return { context, caches, stores, listeners, request };
}

test("when the browser won't store what waits, it says so, and still sends it while the page lives", async () => {
  const box = outbox();
  box.context.localStorage.setItem = () => { throw new Error("QuotaExceededError"); };
  box.context.fetch = async () => { throw new Error("offline"); };
  let seen;
  box.onWaiting((waiting, stored) => (seen = { waiting, stored }));
  const result = await box.send("/attempt", { nodeId: 1 });
  assert.deepEqual({ ...result }, { status: "offline", stored: false });
  assert.deepEqual(seen, { waiting: 1, stored: false });
  // A second one waits behind it, in order.
  await box.send("/attempt", { nodeId: 2 });
  assert.equal(seen.waiting, 2);
  // Back online: both go, from the page's memory.
  const sent = [];
  box.context.fetch = async (url, init) => { sent.push(JSON.parse(init.body).nodeId); return Response.json({}); };
  await box.flush();
  assert.deepEqual(sent, [1, 2]);
  assert.equal(seen.waiting, 0);

  // Stored normally, it says so.
  const fine = outbox();
  fine.context.fetch = async () => { throw new Error("offline"); };
  assert.deepEqual({ ...(await fine.send("/attempt", {})) }, { status: "offline", stored: true });
});

test("what one account left waiting is kept for it, not sent as another", async () => {
  const storage = new Map();
  // Alice answers offline, then closes the app.
  const alices = outbox(storage, "Alice");
  alices.context.fetch = async () => { throw new Error("offline"); };
  await alices.send("/api/studies/7/practice/attempt", { nodeId: 1 });
  let waiting;
  alices.onWaiting((n) => (waiting = n));
  assert.equal(waiting, 1);

  // Bob signs in on the same browser: the server would refuse Alice's
  // answer (not his study), and it would be dropped.
  const sent = [];
  const online = (me) => async (url, init) => {
    if (String(url) === "/api/me") return Response.json(me);
    sent.push(JSON.parse(init.body).nodeId);
    return new Response("{}", { status: 404 });
  };
  const bobs = outbox(storage, null);
  bobs.context.fetch = online({ authenticated: true, username: "bob" });
  await bobs.flush();
  assert.deepEqual(sent, []);
  let bobsWaiting;
  bobs.onWaiting((n) => (bobsWaiting = n));
  assert.equal(bobsWaiting, 0);
  // His own answers go as usual, past hers.
  bobs.context.fetch = async (url, init) => { sent.push(JSON.parse(init.body).nodeId); return Response.json({}); };
  assert.equal((await bobs.send("/api/studies/9/practice/attempt", { nodeId: 5 })).status, "sent");
  assert.deepEqual(sent, [5]);
  assert.equal(JSON.parse(storage.get("lirep-m-outbox")).length, 1);

  // Signed out: nothing is sent either.
  const nobody = outbox(storage, null);
  nobody.context.fetch = online({ authenticated: false });
  await nobody.flush();
  assert.deepEqual(sent, [5]);

  // Alice again: hers goes.
  const again = outbox(storage, null);
  again.context.fetch = async (url, init) => {
    if (String(url) === "/api/me") return Response.json({ authenticated: true, username: "Alice" });
    sent.push(JSON.parse(init.body).nodeId);
    return Response.json({});
  };
  await again.flush();
  assert.deepEqual(sent, [5, 1]);
  assert.equal(storage.get("lirep-m-outbox"), "[]");
});

test("what was queued before accounts were kept is sent by whoever is signed in", async () => {
  const storage = new Map([["lirep-m-outbox", JSON.stringify([{ url: "/attempt", body: { nodeId: 3 } }])]]);
  const box = outbox(storage, "alice");
  const sent = [];
  box.context.fetch = async (url, init) => { sent.push(JSON.parse(init.body).nodeId); return Response.json({}); };
  await box.flush();
  assert.deepEqual(sent, [3]);
});

test("worker never intercepts credentials or unknown API endpoints", async () => {
  const sw = worker();
  sw.context.fetch = () => { throw new Error("should not be intercepted"); };
  assert.equal(await sw.request("/api/lichess-token"), undefined);
  assert.equal(await sw.request("/api/future-private-endpoint"), undefined);
  assert.equal(sw.stores.size, 0);
});

test("no-store answers are not cached and invalidate an older cached copy", async () => {
  const sw = worker();
  sw.context.fetch = async () => Response.json([{ id: 1 }]);
  await sw.request("/api/studies");
  const data = [...sw.stores.values()][0];
  assert.equal(data.size, 1);
  sw.context.fetch = async () => Response.json([{ id: 2 }], { headers: { "Cache-Control": "private, no-store" } });
  assert.deepEqual(await (await sw.request("/api/studies")).json(), [{ id: 2 }]);
  assert.equal(data.size, 0);
  sw.context.fetch = async () => { throw new Error("offline"); };
  assert.equal((await sw.request("/api/studies")).type, "error");
});

test("signed-out me and 401 clear data, while ordinary data still works offline", async () => {
  for (const signedOut of [Response.json({ authenticated: false }), new Response(null, { status: 401 })]) {
    const sw = worker();
    sw.context.fetch = async () => Response.json([{ id: 1 }]);
    await sw.request("/api/studies");
    sw.context.fetch = async () => { throw new Error("offline"); };
    assert.deepEqual(await (await sw.request("/api/studies")).json(), [{ id: 1 }]);
    sw.context.fetch = async () => signedOut.clone();
    await sw.request("/api/me");
    sw.context.fetch = async () => { throw new Error("offline"); };
    assert.equal((await sw.request("/api/studies")).type, "error");
    assert.equal((await sw.request("/api/me")).type, "error");
    // Verified sign-in permits caching again.
    sw.context.fetch = async () => Response.json({ authenticated: true });
    await sw.request("/api/me");
    sw.context.fetch = async () => Response.json([{ id: 2 }]);
    await sw.request("/api/studies");
    sw.context.fetch = async () => { throw new Error("offline"); };
    assert.deepEqual(await (await sw.request("/api/studies")).json(), [{ id: 2 }]);
  }
});

test("late private responses cannot repopulate data after sign-out", async () => {
  const sw = worker();
  let resolve;
  const started = new Promise((done) => {
    sw.context.fetch = () => { done(); return new Promise((ready) => { resolve = ready; }); };
  });
  const pending = sw.request("/api/studies");
  await started;
  sw.context.fetch = async () => Response.json({ authenticated: false });
  await sw.request("/api/me");
  resolve(Response.json([{ id: 1 }]));
  await pending;
  sw.context.fetch = async () => { throw new Error("offline"); };
  assert.equal((await sw.request("/api/studies")).type, "error");
});

test("activation removes old caches, including previously cached tokens", async () => {
  const sw = worker();
  const old = await sw.caches.open("lirep-m-data-1");
  await old.put("/api/lichess-token", Response.json({ token: "dummy" }));
  await new Promise((resolve, reject) => sw.listeners.activate({ waitUntil: (p) => p.then(resolve, reject) }));
  assert.equal(sw.stores.has("lirep-m-data-1"), false);
});
