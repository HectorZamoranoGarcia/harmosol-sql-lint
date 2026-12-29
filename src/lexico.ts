/**
 * Analizador léxico: parte un script SQL en sentencias y cada sentencia en tokens.
 *
 * Tolera los tres dialectos de la v1 (SQLite, PostgreSQL y MySQL):
 * comentarios `--`, `#` y `/* *\/`, cadenas con '' o \', identificadores
 * entre "", `` o [], cadenas $tag$ de PostgreSQL, el comando DELIMITER de MySQL
 * y los bloques `COPY … FROM stdin` de los volcados de PostgreSQL.
 */

export type TipoToken = "palabra" | "citado" | "cadena" | "numero" | "simbolo";

export interface Token {
  tipo: TipoToken;
  valor: string;
  /** Carácter de apertura de un identificador citado: `"`, `` ` `` o `[`. */
  comilla?: string;
}

export interface Sentencia {
  tokens: Token[];
  texto: string;
}

const RE_DELIMITER = /DELIMITER[ \t]+(\S+)[^\n]*/iy;
const RE_NUMERO = /\d+(?:\.\d+)?/y;
const RE_PALABRA = /[A-Za-z_À-￿][\w$À-￿]*/y;
const RE_DOLAR = /\$([A-Za-z_]\w*)?\$/y;

function leerHasta(sql: string, desde: number, cierre: string, dobladoEscapa: boolean, barraEscapa: boolean): [string, number] {
  let valor = "";
  let i = desde;
  while (i < sql.length) {
    const c = sql[i]!;
    if (barraEscapa && c === "\\" && i + 1 < sql.length) {
      valor += sql[i + 1];
      i += 2;
      continue;
    }
    if (c === cierre) {
      if (dobladoEscapa && sql[i + 1] === cierre) {
        valor += cierre;
        i += 2;
        continue;
      }
      return [valor, i + 1];
    }
    valor += c;
    i++;
  }
  return [valor, sql.length];
}

export function dividirSentencias(sql: string): Sentencia[] {
  const sentencias: Sentencia[] = [];
  let tokens: Token[] = [];
  let inicio = 0;
  let delimitador = ";";
  let inicioLinea = true;
  let i = 0;
  const n = sql.length;

  const cerrar = (fin: number): void => {
    if (tokens.length > 0) sentencias.push({ tokens, texto: sql.slice(inicio, fin).trim() });
    tokens = [];
  };

  const saltarDatosCopy = (): void => {
    const ultima = sentencias[sentencias.length - 1];
    if (!ultima) return;
    const primera = ultima.tokens[0];
    const esCopy = primera?.tipo === "palabra" && primera.valor.toUpperCase() === "COPY";
    const desdeStdin = ultima.tokens.some((t) => t.tipo === "palabra" && t.valor.toUpperCase() === "STDIN");
    if (esCopy && desdeStdin) {
      const fin = sql.indexOf("\n\\.", i);
      i = fin < 0 ? n : fin + 3;
    }
  };

  while (i < n) {
    const c = sql[i]!;
    if (c === "\n") {
      inicioLinea = true;
      i++;
      continue;
    }
    if (c === " " || c === "\t" || c === "\r" || c === "\f") {
      i++;
      continue;
    }
    if (inicioLinea) {
      inicioLinea = false;
      RE_DELIMITER.lastIndex = i;
      const m = RE_DELIMITER.exec(sql);
      if (m) {
        cerrar(i);
        delimitador = m[1]!;
        i = RE_DELIMITER.lastIndex;
        inicio = i;
        continue;
      }
    }
    if (sql.startsWith(delimitador, i)) {
      cerrar(i);
      i += delimitador.length;
      inicio = i;
      saltarDatosCopy();
      inicio = i;
      continue;
    }
    if (c === "-" && sql[i + 1] === "-") {
      const fin = sql.indexOf("\n", i);
      i = fin < 0 ? n : fin;
      continue;
    }
    if (c === "#") {
      const fin = sql.indexOf("\n", i);
      i = fin < 0 ? n : fin;
      continue;
    }
    if (c === "/" && sql[i + 1] === "*") {
      const fin = sql.indexOf("*/", i + 2);
      i = fin < 0 ? n : fin + 2;
      continue;
    }
    if (c === "'") {
      const [valor, sig] = leerHasta(sql, i + 1, "'", true, true);
      tokens.push({ tipo: "cadena", valor });
      i = sig;
      continue;
    }
    if (c === '"' || c === "`") {
      const [valor, sig] = leerHasta(sql, i + 1, c, true, false);
      tokens.push({ tipo: "citado", valor, comilla: c });
      i = sig;
      continue;
    }
    if (c === "[") {
      const [valor, sig] = leerHasta(sql, i + 1, "]", false, false);
      tokens.push({ tipo: "citado", valor, comilla: "[" });
      i = sig;
      continue;
    }
    if (c === "$") {
      RE_DOLAR.lastIndex = i;
      const m = RE_DOLAR.exec(sql);
      if (m) {
        const etiqueta = m[0];
        const fin = sql.indexOf(etiqueta, RE_DOLAR.lastIndex);
        const hasta = fin < 0 ? n : fin;
        tokens.push({ tipo: "cadena", valor: sql.slice(RE_DOLAR.lastIndex, hasta) });
        i = fin < 0 ? n : fin + etiqueta.length;
        continue;
      }
    }
    RE_NUMERO.lastIndex = i;
    const num = /\d/.test(c) ? RE_NUMERO.exec(sql) : null;
    if (num) {
      tokens.push({ tipo: "numero", valor: num[0] });
      i = RE_NUMERO.lastIndex;
      continue;
    }
    RE_PALABRA.lastIndex = i;
    const pal = RE_PALABRA.exec(sql);
    if (pal) {
      tokens.push({ tipo: "palabra", valor: pal[0] });
      i = RE_PALABRA.lastIndex;
      continue;
    }
    tokens.push({ tipo: "simbolo", valor: c });
    i++;
  }
  cerrar(n);
  return sentencias;
}
