/**
 * Parser de DDL básico (SQLite, PostgreSQL y MySQL).
 *
 * Solo entiende lo que el lint necesita: tablas, columnas, tipos, claves
 * primarias y foráneas, CHECK y comentarios. Lo demás se clasifica como
 * ignorado (fuera de alcance) o no entendido, y nunca lanza excepciones.
 */

import type { Columna, Dialecto, Esquema, Tabla } from "./esquema.js";
import { dividirSentencias, type Sentencia, type Token } from "./lexico.js";

const PALABRAS_FIN_TIPO = new Set([
  "NOT", "NULL", "PRIMARY", "REFERENCES", "DEFAULT", "CHECK", "UNIQUE", "COMMENT",
  "AUTO_INCREMENT", "AUTOINCREMENT", "CONSTRAINT", "GENERATED", "COLLATE", "ON", "AS", "IDENTITY",
]);

const TIPOS_CONOCIDOS = new Set([
  "INT", "INTEGER", "SMALLINT", "TINYINT", "MEDIUMINT", "BIGINT", "DECIMAL", "NUMERIC", "NUMBER",
  "FLOAT", "REAL", "DOUBLE", "CHAR", "VARCHAR", "NCHAR", "NVARCHAR", "CHARACTER", "TEXT", "BIT",
  "BINARY", "VARBINARY", "BLOB", "TIMESTAMP", "TIME", "DATE", "DATETIME", "YEAR", "ENUM", "SET",
]);

/** Sentencias que se reconocen y se descartan sin aviso (datos, sesión, índices…). */
const SENTENCIAS_SILENCIOSAS = new Set([
  "INSERT", "UPDATE", "DELETE", "SET", "USE", "DROP", "BEGIN", "COMMIT", "ROLLBACK", "START",
  "LOCK", "UNLOCK", "PRAGMA", "SELECT", "GRANT", "REVOKE", "ANALYZE", "VACUUM", "COPY", "TRUNCATE",
  "REPLACE", "END", "SAVEPOINT", "RELEASE", "REINDEX", "CHECKPOINT", "DECLARE", "CALL", "EXEC",
]);

const OBJETOS_SILENCIOSOS = new Set(["INDEX", "SEQUENCE", "SCHEMA", "DATABASE", "EXTENSION", "UNIQUE", "ROLE", "USER"]);

const OBJETOS_FUERA_DE_ALCANCE: Record<string, string> = {
  VIEW: "vista",
  MATERIALIZED: "vista materializada",
  TRIGGER: "trigger",
  PROCEDURE: "procedimiento",
  FUNCTION: "función",
  TYPE: "tipo de usuario",
  DOMAIN: "dominio",
  RULE: "regla",
  EVENT: "evento",
};

function palabra(t: Token | undefined): string | null {
  return t && t.tipo === "palabra" ? t.valor.toUpperCase() : null;
}

function esSimbolo(t: Token | undefined, s: string): boolean {
  return t !== undefined && t.tipo === "simbolo" && t.valor === s;
}

class Cursor {
  i = 0;
  constructor(readonly tokens: Token[]) {}
  ver(k = 0): Token | undefined {
    return this.tokens[this.i + k];
  }
  fin(): boolean {
    return this.i >= this.tokens.length;
  }
  tomar(): Token | undefined {
    return this.tokens[this.i++];
  }
  aceptar(...palabras: string[]): boolean {
    for (let k = 0; k < palabras.length; k++) {
      if (palabra(this.ver(k)) !== palabras[k]) return false;
    }
    this.i += palabras.length;
    return true;
  }
  /** Lee un nombre, posiblemente calificado (`esquema.tabla`), y devuelve sus partes. */
  nombre(): { partes: string[]; citado: string | null } | null {
    const partes: string[] = [];
    let citado: string | null = null;
    for (;;) {
      const t = this.ver();
      if (!t || (t.tipo !== "palabra" && t.tipo !== "citado")) break;
      this.i++;
      partes.push(t.valor);
      citado = t.tipo === "citado" ? (t.comilla ?? null) : null;
      if (esSimbolo(this.ver(), ".")) this.i++;
      else break;
    }
    return partes.length > 0 ? { partes, citado } : null;
  }
  /** Si el siguiente token es `(`, devuelve los tokens interiores y avanza tras el `)`. */
  parentesis(): Token[] | null {
    if (!esSimbolo(this.ver(), "(")) return null;
    let profundidad = 0;
    const inicio = this.i + 1;
    while (!this.fin()) {
      const t = this.tomar();
      if (esSimbolo(t, "(")) profundidad++;
      else if (esSimbolo(t, ")")) {
        profundidad--;
        if (profundidad === 0) return this.tokens.slice(inicio, this.i - 1);
      }
    }
    return this.tokens.slice(inicio);
  }
}

function separarPorComas(tokens: Token[]): Token[][] {
  const grupos: Token[][] = [];
  let actual: Token[] = [];
  let profundidad = 0;
  for (const t of tokens) {
    if (esSimbolo(t, "(")) profundidad++;
    if (esSimbolo(t, ")")) profundidad--;
    if (profundidad === 0 && esSimbolo(t, ",")) {
      grupos.push(actual);
      actual = [];
    } else {
      actual.push(t);
    }
  }
  if (actual.length > 0) grupos.push(actual);
  return grupos;
}

function texto(tokens: Token[]): string {
  return tokens
    .map((t) => (t.tipo === "cadena" ? `'${t.valor}'` : t.valor))
    .join(" ")
    .replace(/\s*\(\s*/g, "(")
    .replace(/\s*\)/g, ")")
    .replace(/\s*,\s*/g, ", ");
}

/** Nombres de columna de una lista `(a, b DESC, c(10))`. */
function listaColumnas(tokens: Token[] | null): string[] {
  if (!tokens) return [];
  return separarPorComas(tokens)
    .map((g) => g.find((t) => t.tipo === "palabra" || t.tipo === "citado")?.valor)
    .filter((v): v is string => v !== undefined);
}

function ultima(partes: string[]): string {
  return partes[partes.length - 1] ?? "";
}

function leerReferencia(c: Cursor): { tabla: string; columnas: string[] } | null {
  const ref = c.nombre();
  if (!ref) return null;
  return { tabla: ultima(ref.partes), columnas: listaColumnas(c.parentesis()) };
}

function leerColumna(tokens: Token[]): Columna | null {
  const c = new Cursor(tokens);
  const nombre = c.nombre();
  if (!nombre) return null;
  const columna: Columna = {
    nombre: ultima(nombre.partes),
    citado: nombre.citado,
    tipo: "",
    esClavePrimaria: false,
    referencia: null,
    comentario: null,
    check: null,
  };

  const tipo: string[] = [];
  while (!c.fin()) {
    const t = c.ver()!;
    const p = palabra(t);
    if (p !== null && PALABRAS_FIN_TIPO.has(p)) break;
    if (p === "CHARACTER" && palabra(c.ver(1)) === "SET") break;
    if (esSimbolo(t, "(")) {
      if (tipo.length === 0) break;
      tipo[tipo.length - 1] = `${tipo[tipo.length - 1] ?? ""}(${texto(c.parentesis() ?? [])})`;
      continue;
    }
    if (t.tipo !== "palabra") break;
    tipo.push(t.valor);
    c.tomar();
  }
  columna.tipo = tipo.join(" ").toLowerCase();

  while (!c.fin()) {
    if (c.aceptar("PRIMARY", "KEY")) {
      columna.esClavePrimaria = true;
    } else if (c.aceptar("REFERENCES")) {
      const ref = leerReferencia(c);
      if (ref) columna.referencia = { tabla: ref.tabla, columna: ref.columnas[0] ?? null };
    } else if (c.aceptar("COMMENT")) {
      const t = c.ver();
      if (t?.tipo === "cadena") {
        columna.comentario = t.valor;
        c.tomar();
      }
    } else if (c.aceptar("CHECK")) {
      columna.check = texto(c.parentesis() ?? []);
    } else if (!c.parentesis()) {
      c.tomar();
    }
  }
  return columna;
}

function leerElemento(tokens: Token[], tabla: Tabla): void {
  const c = new Cursor(tokens);
  if (c.aceptar("CONSTRAINT")) c.nombre();
  const p = palabra(c.ver());

  if (c.aceptar("PRIMARY", "KEY")) {
    tabla.clavePrimaria = listaColumnas(c.parentesis());
    return;
  }
  if (c.aceptar("FOREIGN", "KEY")) {
    if (!esSimbolo(c.ver(), "(")) c.nombre();
    const columnas = listaColumnas(c.parentesis());
    if (c.aceptar("REFERENCES")) {
      const ref = leerReferencia(c);
      if (ref) tabla.foraneas.push({ columnas, tabla: ref.tabla, columnasRef: ref.columnas });
    }
    return;
  }
  if (c.aceptar("CHECK")) {
    tabla.checks.push(texto(c.parentesis() ?? []));
    return;
  }
  if (p === "UNIQUE" || p === "FULLTEXT" || p === "SPATIAL" || p === "EXCLUDE" || p === "LIKE") return;
  if (p === "KEY" || p === "INDEX") {
    // `KEY idx (a)` es un índice de MySQL; `key VARCHAR(10)` sería una columna llamada key.
    const siguiente = palabra(c.ver(1));
    const esIndice =
      esSimbolo(c.ver(1), "(") || c.ver(1)?.tipo === "citado" || (siguiente !== null && !TIPOS_CONOCIDOS.has(siguiente));
    if (esIndice) return;
  }
  const columna = leerColumna(tokens.slice(c.i));
  if (columna) tabla.columnas.push(columna);
}

function nuevaTabla(nombre: string, citado: string | null): Tabla {
  return { nombre, citado, columnas: [], clavePrimaria: [], foraneas: [], checks: [], comentario: null };
}

function leerCreateTable(c: Cursor, esquema: Esquema, s: Sentencia): void {
  c.aceptar("IF", "NOT", "EXISTS");
  const nombre = c.nombre();
  if (!nombre) {
    esquema.noEntendidas.push(resumen(s));
    return;
  }
  const cuerpo = c.parentesis();
  if (!cuerpo) {
    esquema.ignoradas.push(`${resumen(s)} (CREATE TABLE … AS/LIKE/PARTITION OF no se analiza)`);
    return;
  }
  const tabla = nuevaTabla(ultima(nombre.partes), nombre.citado);
  for (const elemento of separarPorComas(cuerpo)) leerElemento(elemento, tabla);
  while (!c.fin()) {
    if (c.aceptar("COMMENT")) {
      if (esSimbolo(c.ver(), "=")) c.tomar();
      const t = c.ver();
      if (t?.tipo === "cadena") tabla.comentario = t.valor;
    }
    c.tomar();
  }
  esquema.tablas.push(tabla);
}

type Pendiente = (tablas: Map<string, Tabla>) => void;

function leerAlterTable(c: Cursor, pendientes: Pendiente[]): void {
  c.aceptar("ONLY");
  c.aceptar("IF", "EXISTS");
  c.aceptar("ONLY");
  const nombre = c.nombre();
  if (!nombre) return;
  const clave = ultima(nombre.partes).toLowerCase();
  const acciones = separarPorComas(c.tokens.slice(c.i));
  pendientes.push((tablas) => {
    const tabla = tablas.get(clave);
    if (!tabla) return;
    for (const accion of acciones) {
      const a = new Cursor(accion);
      if (!a.aceptar("ADD")) continue;
      const p = palabra(a.ver());
      const esRestriccion = p === "CONSTRAINT" || p === "PRIMARY" || p === "FOREIGN" || p === "CHECK" || p === "UNIQUE";
      if (esRestriccion) {
        leerElemento(accion.slice(a.i), tabla);
      } else {
        a.aceptar("COLUMN");
        a.aceptar("IF", "NOT", "EXISTS");
        const columna = leerColumna(accion.slice(a.i));
        if (columna) tabla.columnas.push(columna);
      }
    }
  });
}

function leerCommentOn(c: Cursor, pendientes: Pendiente[]): void {
  const objeto = palabra(c.tomar());
  const nombre = c.nombre();
  if (!nombre || !c.aceptar("IS")) return;
  const t = c.ver();
  const comentario = t?.tipo === "cadena" ? t.valor : null;
  if (objeto === "TABLE") {
    const clave = ultima(nombre.partes).toLowerCase();
    pendientes.push((tablas) => {
      const tabla = tablas.get(clave);
      if (tabla) tabla.comentario = comentario;
    });
  } else if (objeto === "COLUMN" && nombre.partes.length >= 2) {
    const clave = (nombre.partes[nombre.partes.length - 2] ?? "").toLowerCase();
    const columna = ultima(nombre.partes).toLowerCase();
    pendientes.push((tablas) => {
      const col = tablas.get(clave)?.columnas.find((x) => x.nombre.toLowerCase() === columna);
      if (col) col.comentario = comentario;
    });
  }
}

function resumen(s: Sentencia): string {
  const plano = s.texto.replace(/\s+/g, " ");
  return plano.length > 70 ? `${plano.slice(0, 70)}…` : plano;
}

function detectarDialecto(sql: string, sentencias: Sentencia[]): Dialecto {
  const puntos = { sqlite: 0, postgres: 0, mysql: 0 };
  for (const s of sentencias) {
    for (const t of s.tokens) {
      if (t.comilla === "`") puntos.mysql++;
      if (t.comilla === "[") puntos.sqlite++;
    }
  }
  if (/ENGINE\s*=|AUTO_INCREMENT|\bUNSIGNED\b/i.test(sql)) puntos.mysql += 5;
  if (/COMMENT\s+ON\b|\bSERIAL\b|::|ALTER\s+TABLE\s+ONLY|CHARACTER\s+VARYING|OWNER\s+TO/i.test(sql)) puntos.postgres += 5;
  if (/\bAUTOINCREMENT\b|\bPRAGMA\b|WITHOUT\s+ROWID/i.test(sql)) puntos.sqlite += 5;
  const orden = (Object.entries(puntos) as [Dialecto, number][]).sort((a, b) => b[1] - a[1]);
  const [primero, segundo] = orden;
  if (!primero || primero[1] === 0 || (segundo && segundo[1] === primero[1])) return "desconocido";
  return primero[0];
}

export interface OpcionesParser {
  dialecto?: Dialecto;
}

export function analizarDDL(sql: string, opciones: OpcionesParser = {}): Esquema {
  const sentencias = dividirSentencias(sql);
  const esquema: Esquema = {
    dialecto: opciones.dialecto ?? detectarDialecto(sql, sentencias),
    tablas: [],
    ignoradas: [],
    noEntendidas: [],
  };
  const pendientes: Pendiente[] = [];

  for (const s of sentencias) {
    const c = new Cursor(s.tokens);
    const primera = palabra(c.ver());
    if (primera === null) {
      esquema.noEntendidas.push(resumen(s));
      continue;
    }
    if (c.aceptar("CREATE")) {
      // Salta modificadores (OR REPLACE, TEMPORARY, DEFINER=…, ALGORITHM=…) hasta el tipo de objeto.
      for (let pasos = 0; pasos < 15 && !c.fin(); pasos++) {
        const p = palabra(c.ver());
        if (p !== null && (p === "TABLE" || p in OBJETOS_FUERA_DE_ALCANCE || OBJETOS_SILENCIOSOS.has(p))) break;
        c.tomar();
      }
      const objeto = palabra(c.ver());
      if (objeto === "TABLE") {
        c.tomar();
        leerCreateTable(c, esquema, s);
      } else if (objeto !== null && objeto in OBJETOS_FUERA_DE_ALCANCE) {
        esquema.ignoradas.push(`${resumen(s)} (${OBJETOS_FUERA_DE_ALCANCE[objeto]})`);
      } else if (objeto === null || !OBJETOS_SILENCIOSOS.has(objeto)) {
        esquema.noEntendidas.push(resumen(s));
      }
      continue;
    }
    if (c.aceptar("ALTER", "TABLE")) {
      leerAlterTable(c, pendientes);
      continue;
    }
    if (c.aceptar("ALTER")) continue;
    if (c.aceptar("COMMENT", "ON")) {
      leerCommentOn(c, pendientes);
      continue;
    }
    if (SENTENCIAS_SILENCIOSAS.has(primera)) continue;
    esquema.noEntendidas.push(resumen(s));
  }

  const porNombre = new Map(esquema.tablas.map((t) => [t.nombre.toLowerCase(), t]));
  for (const aplicar of pendientes) aplicar(porNombre);
  return esquema;
}
