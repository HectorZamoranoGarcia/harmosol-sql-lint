/**
 * Reglas L01–L10 de `REGLAS.md`.
 *
 * Cada regla es determinista y solo mira el esquema analizado. Los textos que
 * ve el usuario están aquí, en español, para poder traducirlos en un solo sitio.
 */

import type { Columna, Esquema, Tabla } from "./esquema.js";

export type Gravedad = "alta" | "media" | "baja";

export interface Hallazgo {
  regla: string;
  gravedad: Gravedad;
  tabla: string | null;
  columna: string | null;
  mensaje: string;
  sugerencia: string;
}

export const GRAVEDAD_REGLA: Record<string, Gravedad> = {
  L01: "alta",
  L02: "media",
  L03: "alta",
  L04: "media",
  L05: "media",
  L06: "media",
  L07: "baja",
  L08: "media",
  L09: "baja",
  L10: "baja",
};

// ── utilidades ──────────────────────────────────────────────────────────────

/** Parte un identificador en palabras en minúsculas: `fechaAlta_cliente` → [fecha, alta, cliente]. */
export function segmentos(nombre: string): string[] {
  return nombre
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .split(/[\s_-]+/)
    .filter((s) => s.length > 0)
    .map((s) => s.toLowerCase());
}

function compacto(nombre: string): string {
  return segmentos(nombre).join("");
}

function formasSingulares(nombre: string): Set<string> {
  const n = compacto(nombre);
  const formas = new Set([n]);
  if (n.endsWith("es") && n.length > 4) formas.add(n.slice(0, -2));
  if (n.endsWith("s") && n.length > 3) formas.add(n.slice(0, -1));
  return formas;
}

function hallazgo(regla: string, tabla: string | null, columna: string | null, mensaje: string, sugerencia: string): Hallazgo {
  return { regla, gravedad: GRAVEDAD_REGLA[regla] ?? "baja", tabla, columna, mensaje, sugerencia };
}

function ref(tabla: Tabla, columna?: Columna): string {
  return columna ? `${tabla.nombre}.${columna.nombre}` : tabla.nombre;
}

function tieneClavePrimaria(tabla: Tabla): boolean {
  return tabla.clavePrimaria.length > 0 || tabla.columnas.some((c) => c.esClavePrimaria);
}

function esForanea(tabla: Tabla, columna: Columna): boolean {
  const nombre = columna.nombre.toLowerCase();
  return columna.referencia !== null || tabla.foraneas.some((f) => f.columnas.some((c) => c.toLowerCase() === nombre));
}

function esClavePrimariaUnica(tabla: Tabla, columna: Columna): boolean {
  if (columna.esClavePrimaria) return true;
  return tabla.clavePrimaria.length === 1 && tabla.clavePrimaria[0]?.toLowerCase() === columna.nombre.toLowerCase();
}

function clavePrimariaDe(tabla: Tabla): string | null {
  return tabla.columnas.find((c) => c.esClavePrimaria)?.nombre ?? tabla.clavePrimaria[0] ?? null;
}

const RE_TIPO_ENTERO = /^(tiny|small|medium|big)?int(eger)?\b|^number\b/;
const RE_TIPO_CHAR1 = /^(n?char|character)\s*\(\s*1\s*\)$/;
const RE_TIPO_TEXTO_O_ENTERO = /^(text|varchar|char|character|nvarchar|nchar|string|clob|tinytext|mediumtext|longtext)\b|^(tiny|small|medium|big)?int(eger)?\b/;
const RE_TIPO_FLOTANTE = /^(float|real|double)\b/;

// ── L01 · clave foránea implícita ───────────────────────────────────────────

function l01(e: Esquema): Hallazgo[] {
  const salida: Hallazgo[] = [];
  for (const tabla of e.tablas) {
    for (const col of tabla.columnas) {
      if (esForanea(tabla, col) || esClavePrimariaUnica(tabla, col)) continue;
      const segs = segmentos(col.nombre);
      if (segs.length < 2) continue;
      let base: string[] | null = null;
      if (segs[segs.length - 1] === "id") base = segs.slice(0, -1);
      else if (segs[0] === "id") base = segs.slice(1);
      if (!base) continue;
      const buscado = base.join("");
      const destino = e.tablas.find((t) => formasSingulares(t.nombre).has(buscado));
      if (!destino) continue;
      const pk = clavePrimariaDe(destino) ?? "id";
      salida.push(
        hallazgo(
          "L01",
          tabla.nombre,
          col.nombre,
          `${ref(tabla, col)} parece apuntar a ${destino.nombre}, pero no declara la relación.`,
          `Declara REFERENCES ${destino.nombre}(${pk}) en ${ref(tabla, col)}.`,
        ),
      );
    }
  }
  return salida;
}

// ── L02 · tabla sin clave primaria ──────────────────────────────────────────

function l02(e: Esquema): Hallazgo[] {
  return e.tablas
    .filter((t) => !tieneClavePrimaria(t))
    .map((t) =>
      hallazgo("L02", t.nombre, null, `La tabla ${t.nombre} no tiene clave primaria.`, `Añade una clave primaria a ${t.nombre}.`),
    );
}

// ── L03 · nombres crípticos ─────────────────────────────────────────────────

const ABREVIATURAS = new Set(["desc", "amt", "dt", "flg", "cd", "nm", "tp"]);

export function esCriptico(nombre: string): boolean {
  const n = nombre.toLowerCase();
  if (n === "id") return false;
  if (n.length <= 2) return true;
  if (/\d$/.test(n)) return true;
  if (!/[aeiouáéíóúü]/.test(n)) return true;
  return segmentos(nombre).some((s) => ABREVIATURAS.has(s));
}

function l03(e: Esquema): Hallazgo[] {
  const salida: Hallazgo[] = [];
  for (const tabla of e.tablas) {
    if (esCriptico(tabla.nombre)) {
      salida.push(
        hallazgo("L03", tabla.nombre, null, `El nombre de tabla «${tabla.nombre}» es críptico o abreviado.`, "Usa un nombre completo que describa su contenido."),
      );
    }
    for (const col of tabla.columnas) {
      if (esCriptico(col.nombre)) {
        salida.push(
          hallazgo("L03", tabla.nombre, col.nombre, `El nombre de columna ${ref(tabla, col)} es críptico o abreviado.`, "Usa un nombre completo que describa su contenido."),
        );
      }
    }
  }
  return salida;
}

// ── L04 · nombre genérico repetido ──────────────────────────────────────────

const GENERICOS = new Set(["estado", "status", "tipo", "type", "fecha", "date", "valor", "value", "nombre", "name", "codigo", "code"]);

function l04(e: Esquema): Hallazgo[] {
  const apariciones = new Map<string, { tabla: Tabla; col: Columna }[]>();
  for (const tabla of e.tablas) {
    for (const col of tabla.columnas) {
      const n = col.nombre.toLowerCase();
      if (!GENERICOS.has(n)) continue;
      apariciones.set(n, [...(apariciones.get(n) ?? []), { tabla, col }]);
    }
  }
  const salida: Hallazgo[] = [];
  for (const lista of apariciones.values()) {
    if (new Set(lista.map((x) => x.tabla.nombre)).size < 3) continue;
    for (const { tabla, col } of lista) {
      if (col.comentario) continue;
      salida.push(
        hallazgo(
          "L04",
          tabla.nombre,
          col.nombre,
          `«${col.nombre}» se repite en ${lista.length} tablas; ${ref(tabla, col)} es ambigua.`,
          `Renómbrala (p. ej. ${col.nombre.toLowerCase()}_${segmentos(tabla.nombre).join("_")}) o añade un comentario que la distinga.`,
        ),
      );
    }
  }
  return salida;
}

// ── L05 · códigos mágicos ───────────────────────────────────────────────────

const PALABRAS_CODIGO = new Set(["estado", "status", "tipo", "type", "state", "kind", "flag", "cod"]);

function tieneDominio(tabla: Tabla, col: Columna): boolean {
  if (col.check || col.comentario || esForanea(tabla, col)) return true;
  const re = new RegExp(`\\b${col.nombre.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
  return tabla.checks.some((ch) => re.test(ch));
}

function l05(e: Esquema): Hallazgo[] {
  const salida: Hallazgo[] = [];
  for (const tabla of e.tablas) {
    for (const col of tabla.columnas) {
      const segs = segmentos(col.nombre);
      if (segs.includes("id") || !segs.some((s) => PALABRAS_CODIGO.has(s))) continue;
      if (!RE_TIPO_ENTERO.test(col.tipo) && !RE_TIPO_CHAR1.test(col.tipo)) continue;
      if (tieneDominio(tabla, col)) continue;
      salida.push(
        hallazgo(
          "L05",
          tabla.nombre,
          col.nombre,
          `${ref(tabla, col)} (${col.tipo}) guarda códigos sin decir qué significa cada valor.`,
          `Añade CHECK (${col.nombre} IN (…)), una tabla de catálogo con REFERENCES o un comentario con los valores.`,
        ),
      );
    }
  }
  return salida;
}

// ── L06 · fechas o importes con tipo ambiguo ────────────────────────────────

const PALABRAS_FECHA = new Set(["fecha", "date", "creado", "alta"]);
const SUFIJOS_FECHA = new Set(["at", "en"]);
const PALABRAS_IMPORTE = new Set(["precio", "importe", "total", "amount", "price"]);

function l06(e: Esquema): Hallazgo[] {
  const salida: Hallazgo[] = [];
  for (const tabla of e.tablas) {
    for (const col of tabla.columnas) {
      const segs = segmentos(col.nombre);
      const ultimo = segs[segs.length - 1] ?? "";
      const esFecha = segs.some((s) => PALABRAS_FECHA.has(s)) || (segs.length >= 2 && SUFIJOS_FECHA.has(ultimo));
      const esImporte = segs.some((s) => PALABRAS_IMPORTE.has(s));
      if (esFecha && RE_TIPO_TEXTO_O_ENTERO.test(col.tipo) && !col.comentario) {
        salida.push(
          hallazgo("L06", tabla.nombre, col.nombre, `${ref(tabla, col)} parece una fecha pero es ${col.tipo}.`, "Usa DATE o TIMESTAMP, o documenta el formato en un comentario."),
        );
      } else if (esImporte && RE_TIPO_FLOTANTE.test(col.tipo)) {
        salida.push(
          hallazgo("L06", tabla.nombre, col.nombre, `${ref(tabla, col)} parece un importe pero es ${col.tipo} (coma flotante).`, "Usa DECIMAL(p,2) o NUMERIC(p,2)."),
        );
      }
    }
  }
  return salida;
}

// ── L07 · columnas no autoexplicativas sin comentario ───────────────────────

function l07(e: Esquema, previos: Hallazgo[]): Hallazgo[] {
  if (e.dialecto !== "postgres" && e.dialecto !== "mysql") return [];
  const marcadas = new Set(
    previos
      .filter((h) => ["L03", "L04", "L05", "L06"].includes(h.regla) && h.columna !== null)
      .map((h) => `${h.tabla}.${h.columna}`),
  );
  const salida: Hallazgo[] = [];
  for (const tabla of e.tablas) {
    for (const col of tabla.columnas) {
      if (col.comentario || !marcadas.has(`${tabla.nombre}.${col.nombre}`)) continue;
      const sugerencia =
        e.dialecto === "postgres"
          ? `Añade COMMENT ON COLUMN ${ref(tabla, col)} IS '…'.`
          : `Añade COMMENT '…' a la definición de ${ref(tabla, col)}.`;
      salida.push(hallazgo("L07", tabla.nombre, col.nombre, `${ref(tabla, col)} tiene avisos y ningún comentario que la explique.`, sugerencia));
    }
  }
  return salida;
}

// ── L08 · identificadores que exigen comillas ───────────────────────────────

const RESERVADAS = new Set([
  "order", "user", "group", "date", "select", "table", "key", "value", "from", "where", "index", "limit", "column", "check", "default",
]);

function motivoComillas(nombre: string, citado: string | null, e: Esquema): string | null {
  if (RESERVADAS.has(nombre.toLowerCase())) return "es una palabra reservada";
  if (/[\s-]/.test(nombre)) return "tiene espacios o guiones";
  if (citado === '"' && /[A-Z]/.test(nombre) && (e.dialecto === "postgres" || e.dialecto === "desconocido")) {
    return "tiene mayúsculas entre comillas dobles (distingue mayúsculas)";
  }
  return null;
}

function l08(e: Esquema): Hallazgo[] {
  const salida: Hallazgo[] = [];
  for (const tabla of e.tablas) {
    const mt = motivoComillas(tabla.nombre, tabla.citado, e);
    if (mt) salida.push(hallazgo("L08", tabla.nombre, null, `La tabla «${tabla.nombre}» ${mt} y obliga a usar comillas.`, "Renómbrala en minúsculas, sin espacios y sin palabras reservadas."));
    for (const col of tabla.columnas) {
      const mc = motivoComillas(col.nombre, col.citado, e);
      if (mc) salida.push(hallazgo("L08", tabla.nombre, col.nombre, `${ref(tabla, col)} ${mc} y obliga a usar comillas.`, "Renómbrala en minúsculas, sin espacios y sin palabras reservadas."));
    }
  }
  return salida;
}

// ── L09 · convenciones mezcladas ────────────────────────────────────────────

function l09(e: Esquema): Hallazgo[] {
  const salida: Hallazgo[] = [];
  const nombres = e.tablas.flatMap((t) => [t.nombre, ...t.columnas.map((c) => c.nombre)]);
  const snake = nombres.filter((n) => n.includes("_")).length;
  const camel = nombres.filter((n) => !n.includes("_") && /[a-z][A-Z]/.test(n)).length;
  const clasificados = snake + camel;
  if (clasificados > 0 && snake / clasificados > 0.2 && camel / clasificados > 0.2) {
    salida.push(hallazgo("L09", null, null, `El esquema mezcla snake_case (${snake}) y camelCase (${camel}).`, "Elige una sola convención para todo el esquema."));
  }
  if (e.tablas.length >= 2) {
    const plurales = e.tablas.filter((t) => {
      const ultimo = segmentos(t.nombre).pop() ?? "";
      return ultimo.endsWith("s") && !/(ss|us|is)$/.test(ultimo);
    }).length;
    const singulares = e.tablas.length - plurales;
    if (plurales / e.tablas.length > 0.2 && singulares / e.tablas.length > 0.2) {
      salida.push(hallazgo("L09", null, null, `Hay tablas en plural (${plurales}) y en singular (${singulares}).`, "Nombra todas las tablas en plural o todas en singular."));
    }
  }
  return salida;
}

// ── L10 · tabla demasiado ancha ─────────────────────────────────────────────

function l10(e: Esquema): Hallazgo[] {
  return e.tablas
    .filter((t) => t.columnas.length > 40)
    .map((t) =>
      hallazgo("L10", t.nombre, null, `La tabla ${t.nombre} tiene ${t.columnas.length} columnas.`, "Separa grupos de columnas en tablas relacionadas o documenta las que se consultan a menudo."),
    );
}

export function aplicarReglas(e: Esquema): Hallazgo[] {
  const base = [...l01(e), ...l02(e), ...l03(e), ...l04(e), ...l05(e), ...l06(e)];
  return [...base, ...l07(e, base), ...l08(e), ...l09(e), ...l10(e)];
}
