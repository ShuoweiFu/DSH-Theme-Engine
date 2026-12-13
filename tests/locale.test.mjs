import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const srcDir = join(here, "..", "client", "src");
const localeDir = join(here, "..", "locale");
const order = ["de", "es", "fr", "ja", "pt", "ru"];
const files = [
  ...order.map((code) => "02-locale-" + code + ".js"),
  "02-locale.js",
];

function loadDictionaries() {
  const source = files
    .map((name) => readFileSync(join(srcDir, name), "utf8"))
    .join("\n");
  return new Function(
    source +
      "\nreturn { zh, en, de, es, fr, ja, pt, ru, dictFor, makeTranslate };"
  )();
}

const dictionaries = loadDictionaries();
const codes = ["zh", "en", "de", "es", "fr", "ja", "pt", "ru"];

test("all eight dictionaries share one key set and order", () => {
  const base = Object.keys(dictionaries.zh);
  assert.equal(base.length, 546);
  for (const code of codes) {
    const keys = Object.keys(dictionaries[code]);
    assert.equal(keys.length, base.length, code + " key count");
    assert.deepEqual(keys, base, code + " key order");
  }
});

test("every translated value is a non-empty string", () => {
  for (const code of codes) {
    for (const [key, value] of Object.entries(dictionaries[code])) {
      assert.equal(typeof value, "string", code + "." + key);
      assert.notEqual(value.trim(), "", code + "." + key);
    }
  }
});

test("placeholders survive translation", () => {
  const placeholders = (value) =>
    (String(value).match(/\{[a-z]+\}/g) || []).sort().join(",");
  for (const code of codes) {
    for (const key of Object.keys(dictionaries.zh)) {
      assert.equal(
        placeholders(dictionaries[code][key]),
        placeholders(dictionaries.zh[key]),
        code + "." + key
      );
    }
  }
});

test("locale ids and regional tags resolve to the right dictionary", () => {
  assert.equal(dictionaries.dictFor("zh"), dictionaries.zh);
  assert.equal(dictionaries.dictFor("zh-CN"), dictionaries.zh);
  assert.equal(dictionaries.dictFor("de-DE"), dictionaries.de);
  assert.equal(dictionaries.dictFor("es-419"), dictionaries.es);
  assert.equal(dictionaries.dictFor("fr"), dictionaries.fr);
  assert.equal(dictionaries.dictFor("ja"), dictionaries.ja);
  assert.equal(dictionaries.dictFor("pt-BR"), dictionaries.pt);
  assert.equal(dictionaries.dictFor("ru"), dictionaries.ru);
  assert.equal(dictionaries.dictFor("en-GB"), dictionaries.en);
  assert.equal(dictionaries.dictFor("xx"), dictionaries.en);
  assert.equal(dictionaries.dictFor(undefined), dictionaries.en);
});

test("plugin metadata exists for every supported language", () => {
  for (const code of codes) {
    const meta = JSON.parse(readFileSync(join(localeDir, code + ".json"), "utf8")).meta;
    assert.equal(typeof meta.title, "string", code + " title");
    assert.notEqual(meta.title.trim(), "", code + " title");
    assert.equal(typeof meta.description, "string", code + " description");
    assert.notEqual(meta.description.trim(), "", code + " description");
  }
});

test("makeTranslate falls back to the key for unknown copy", () => {
  const t = dictionaries.makeTranslate("de");
  assert.equal(t("crashTitle"), dictionaries.de.crashTitle);
  assert.equal(t("__missing_key__"), "__missing_key__");
});
