import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

// The adapter's install path needs a live document, so the factory's top-level
// installClaudeAdapter() call must stay a no-op in this harness. Only the pure
// decision function is exercised here; the DOM wiring is the browser's own
// behaviour and is kept deliberately thin.
const SOURCE_PATH = fileURLToPath(new URL("../client/src/22-claude-style.js", import.meta.url));
const source = readFileSync(SOURCE_PATH, "utf8");
const context = vm.createContext({ console });
vm.runInContext(
  source + "\n;globalThis.__adapter = globalThis.__claudeStyleAdapter;",
  context,
  { filename: SOURCE_PATH }
);
const { claudeMarkState } = context.__adapter;

test("the protocol mark needs the skin present", () => {
  assert.equal(claudeMarkState({ skin: false, enabled: true, canvasLive: true, webLive: false }), false);
  assert.equal(claudeMarkState({ skin: false, enabled: true, canvasLive: false, webLive: true }), false);
});

test("the protocol mark needs our wallpaper live", () => {
  assert.equal(claudeMarkState({ skin: true, enabled: true, canvasLive: false, webLive: false }), false);
});

test("a disabled engine owes no mark even with layers mounted", () => {
  assert.equal(claudeMarkState({ skin: true, enabled: false, canvasLive: true, webLive: true }), false);
});

test("the shader canvas alone owes the mark", () => {
  assert.equal(claudeMarkState({ skin: true, enabled: true, canvasLive: true, webLive: false }), true);
});

test("the web-mode frame alone owes the mark", () => {
  assert.equal(claudeMarkState({ skin: true, enabled: true, canvasLive: false, webLive: true }), true);
});

test("both layers owe the mark and never double it", () => {
  assert.equal(claudeMarkState({ skin: true, enabled: true, canvasLive: true, webLive: true }), true);
});

// ---------------------------------------------------------------------------
// Lifecycle: the mark is written and withdrawn by the adapter, not the pure
// decision. These tests run the real source in a minimal DOM so the observer
// wiring (including the canvas reveal) is exercised rather than assumed.
// ---------------------------------------------------------------------------

function makeElement() {
  const attrs = new Set();
  return {
    dataset: {},
    isConnected: true,
    hasAttribute: (name) => attrs.has(name),
    setAttribute: (name) => attrs.add(name),
    removeAttribute: (name) => attrs.delete(name),
  };
}

function bootAdapter({ skin = true, enabled = "on", opacity = "1", display = "block", frame = null } = {}) {
  const body = makeElement();
  const root = makeElement();
  if (skin) body.setAttribute("data-dsh-claude-style");
  root.dataset.lgEnabled = enabled;

  const canvas = { isConnected: true, __opacity: opacity, __display: display };
  let webFrame = frame;
  const document = {
    body,
    documentElement: root,
    querySelector: (selector) => {
      if (selector === "canvas[data-liquid-glass]") return canvas;
      if (selector === ".lg-web-frame") return webFrame;
      return null;
    },
  };

  let observer;
  class MutationObserver {
    constructor(callback) {
      this.callback = callback;
      observer = this;
    }
    observe() {}
    disconnect() {}
  }

  const context = vm.createContext({
    console,
    document,
    MutationObserver,
    getComputedStyle: (element) => ({
      display: element.__display ?? "block",
      visibility: "visible",
      opacity: element.__opacity ?? "1",
    }),
  });
  vm.runInContext(source, context, { filename: SOURCE_PATH });

  return {
    body,
    root,
    canvas,
    mark: () => body.hasAttribute("data-we-wallpaper"),
    skinOn: () => body.setAttribute("data-dsh-claude-style"),
    skinOff: () => body.removeAttribute("data-dsh-claude-style"),
    setOpacity: (value) => { canvas.__opacity = value; },
    setDisplay: (value) => { canvas.__display = value; },
    setFrame: (value) => { webFrame = value; },
    flush: () => observer.callback(),
  };
}

test("the mark waits for the canvas reveal and leaves when it is parked again", () => {
  const env = bootAdapter({ opacity: "0" });
  assert.equal(env.mark(), false, "an unpainted canvas is not a wallpaper layer");
  env.setOpacity("1");
  env.flush();
  assert.equal(env.mark(), true, "the first painted frame owes the mark");
  env.setOpacity("0");
  env.flush();
  assert.equal(env.mark(), false, "a parked canvas withdraws the mark");
});

test("a canvas hidden by a mode rule never counts", () => {
  const env = bootAdapter({ opacity: "1", display: "none" });
  assert.equal(env.mark(), false);
});

test("the mark leaves with the skin and returns with it", () => {
  const env = bootAdapter();
  assert.equal(env.mark(), true);
  env.skinOff();
  env.flush();
  assert.equal(env.mark(), false);
  assert.equal(env.root.dataset.lgClaudeStyle, undefined);
  env.skinOn();
  env.flush();
  assert.equal(env.mark(), true);
  assert.equal(env.root.dataset.lgClaudeStyle, "on");
});

test("the web frame alone carries the mark while the canvas is unpainted", () => {
  const env = bootAdapter({ opacity: "0" });
  assert.equal(env.mark(), false);
  env.setFrame({ isConnected: true });
  env.flush();
  assert.equal(env.mark(), true);
  env.setFrame(null);
  env.flush();
  assert.equal(env.mark(), false);
});
