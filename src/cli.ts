#!/usr/bin/env node
/**
 * CLI local sin red para auditar esquemas DDL antes de conectar un LLM (Text-to-SQL).
 * Uso:
 *   harmosol-sql-lint schema.sql
 *   harmosol-sql-lint schema.sql --json
 *   cat schema.sql | harmosol-sql-lint
 */

import fs from "node:fs";
import path from "node:path";
import { lintarEsquema, type Dialecto } from "./index.js";

function printHelp(): void {
  console.log(`harmosol-sql-lint — Zero-dependency SQL schema linter for Text-to-SQL

Usage:
  harmosol-sql-lint <schema.sql> [--json] [--dialect postgres|mysql|sqlite|tsql] [--min-score 80]
  cat schema.sql | harmosol-sql-lint

Options:
  --json               Output machine-readable JSON (great for CI)
  --dialect <name>     Force SQL dialect (auto-detected by default)
  --min-score <0-100>  Exit with code 1 if score is below threshold
  -h, --help           Show this help

Web UI (100% local in browser): https://harmosol.pages.dev/lint
`);
}

function readStdin(): string {
  return fs.readFileSync(0, "utf8");
}

function main(): number {
  const args = process.argv.slice(2);
  let filePath: string | null = null;
  let asJson = false;
  let dialect: Dialecto | undefined;
  let minScore: number | null = null;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "-h" || a === "--help") {
      printHelp();
      return 0;
    }
    if (a === "--json") {
      asJson = true;
      continue;
    }
    if (a === "--dialect" && args[i + 1]) {
      dialect = args[++i] as Dialecto;
      continue;
    }
    if (a === "--min-score" && args[i + 1]) {
      minScore = Number(args[++i]);
      continue;
    }
    if (!a.startsWith("-") && !filePath) {
      filePath = a;
    }
  }

  let sql = "";
  if (filePath) {
    const resolved = path.resolve(filePath);
    if (!fs.existsSync(resolved)) {
      console.error(`Error: file not found: ${resolved}`);
      return 2;
    }
    sql = fs.readFileSync(resolved, "utf8");
  } else if (!process.stdin.isTTY) {
    sql = readStdin();
  } else {
    printHelp();
    return 1;
  }

  const res = lintarEsquema(sql, dialect ? { dialecto: dialect } : {});

  if (asJson) {
    console.log(
      JSON.stringify(
        {
          score: res.nota,
          band: res.tramo,
          dialect: res.esquema.dialecto,
          tables: res.esquema.tablas.length,
          columns: res.esquema.tablas.reduce((acc, t) => acc + t.columnas.length, 0),
          findings: res.hallazgos,
          warnings: res.avisos,
        },
        null,
        2,
      ),
    );
  } else {
    const cols = res.esquema.tablas.reduce((acc, t) => acc + t.columnas.length, 0);
    console.log(`\n✠ HARMOSOL SQL LINT`);
    console.log(`Score: ${res.nota}/100 (${res.tramo})`);
    console.log(`Schema: ${res.esquema.tablas.length} tables · ${cols} columns · dialect: ${res.esquema.dialecto}\n`);

    if (res.hallazgos.length === 0) {
      console.log("No schema ambiguity signals found.");
    } else {
      for (const h of res.hallazgos) {
        const tag = h.gravedad === "alta" ? "[HIGH]" : h.gravedad === "media" ? "[MED ]" : "[LOW ]";
        const target = h.tabla ? (h.columna ? `${h.tabla}.${h.columna}` : h.tabla) : "schema";
        console.log(`${tag} ${h.regla} — ${target}`);
        console.log(`       ${h.mensaje}`);
        if (h.sugerencia) console.log(`       → ${h.sugerencia}`);
      }
    }
    if (res.avisos.length > 0) {
      console.log("\nNotices:");
      for (const av of res.avisos) console.log(`  - ${av}`);
    }
    console.log("");
  }

  if (minScore !== null && Number.isFinite(minScore) && res.nota < minScore) {
    return 1;
  }
  return 0;
}

process.exit(main());
