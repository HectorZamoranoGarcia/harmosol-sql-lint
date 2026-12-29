# harmosol-sql-lint

> Zero-dependency, 100% local SQL schema linter that catches schema ambiguities **before** you connect an LLM to your database (Text-to-SQL).

Most Text-to-SQL failures are not "model hallucinations" — they come from cryptic table/column names (`t1`, `st`, `dt`), missing foreign keys, dates stored as `VARCHAR`, money stored as `FLOAT`, or undocumented status codes that force an LLM to guess.

`harmosol-sql-lint` parses your `CREATE TABLE` DDL **locally with zero network calls and zero real data** and scores structural risk signals before you run a single prompt.

- **Try it in your browser (no sign-up, 100% local):** [harmosol.pages.dev/lint](https://harmosol.pages.dev/lint)
- **See a real reproducible LLM evaluation report (PDF + web):** [harmosol.pages.dev/muestra/informe](https://harmosol.pages.dev/muestra/informe)

---

## Quick start (CLI)

```bash
git clone https://github.com/HectorZamoranoGarcia/harmosol-sql-lint.git
cd harmosol-sql-lint
npm install
npm run build

# Analyze a schema file
node dist/cli.js examples/ecommerce-bad.sql

# Machine-readable JSON + CI threshold gate
node dist/cli.js examples/ecommerce-clean.sql --json --min-score 80
```

You can also pipe DDL from `stdin`:

```bash
pg_dump --schema-only mydb | node dist/cli.js --dialect postgres
```

---

## Programmatic API (TypeScript / ESM)

```ts
import { lintarEsquema } from "harmosol-sql-lint";

const result = lintarEsquema(`
  CREATE TABLE invoices (
    invoice_id BIGINT PRIMARY KEY,
    status TEXT NOT NULL CHECK (status IN ('draft', 'issued', 'paid', 'cancelled')),
    net_amount_cents BIGINT NOT NULL
  );
`);

console.log(result.nota, result.tramo, result.hallazgos);
```

---

## What it checks

- **Cryptic identifiers:** opaque table/column names (`t1`, `c1`, `st`, `flg`) that break natural-language grounding.
- **Missing relations & keys:** tables without `PRIMARY KEY` or implicit join keys (`u_id`, `customer_id`) lacking `FOREIGN KEY` constraints.
- **Dangerous types for LLM reasoning:** dates stored as `VARCHAR`/`TEXT`, monetary amounts as `FLOAT`/`DOUBLE`, or untyped integer flags without `CHECK` / `ENUM`.
- **Multi-dialect DDL parser:** auto-detects PostgreSQL, MySQL, SQLite and T-SQL without needing a running database.
- **Privacy by design:** never reads rows, never makes network requests, zero runtime dependencies.

> **Scope note:** This score measures structural signals in your DDL. It does **not** measure the accuracy of a specific LLM. To measure how Claude, GPT, Gemini, Qwen or DeepSeek actually perform on your schema with deterministic grading and known answers, see [Harmosol](https://harmosol.pages.dev).

---

## Development

```bash
npm install
npm test
```

## License

MIT © 2026 [Héctor Zamorano García](https://harmosol.pages.dev)
