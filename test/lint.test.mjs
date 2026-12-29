import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { lintarEsquema } from "../dist/index.js";

const root = path.resolve(import.meta.dirname, "..");

test("flags ambiguity signals on a cryptic schema", () => {
  const sql = fs.readFileSync(path.join(root, "examples/ecommerce-bad.sql"), "utf8");
  const res = lintarEsquema(sql);
  assert.equal(res.esquema.tablas.length, 2);
  assert.ok(res.hallazgos.length > 0, "expected findings on cryptic schema");
  assert.ok(res.nota < 80, `expected score < 80, got ${res.nota}`);
});

test("scores high on a clean, explicit schema", () => {
  const sql = fs.readFileSync(path.join(root, "examples/ecommerce-clean.sql"), "utf8");
  const res = lintarEsquema(sql);
  assert.equal(res.esquema.tablas.length, 2);
  assert.ok(res.nota >= 85, `expected score >= 85, got ${res.nota}`);
});

test("CLI outputs valid JSON with --json", () => {
  const out = execFileSync(
    process.execPath,
    [path.join(root, "dist/cli.js"), path.join(root, "examples/ecommerce-clean.sql"), "--json"],
    { encoding: "utf8" },
  );
  const parsed = JSON.parse(out);
  assert.equal(parsed.tables, 2);
  assert.ok(typeof parsed.score === "number" && parsed.score >= 85);
});
