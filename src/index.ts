/** API pública del lint de esquemas. Todo se ejecuta en local, sin red. */

import type { Dialecto, Esquema } from "./esquema.js";
import { analizarDDL } from "./parser.js";
import { aplicarReglas, type Gravedad, type Hallazgo } from "./reglas.js";

export type { Columna, Dialecto, Esquema, Tabla } from "./esquema.js";
export type { Gravedad, Hallazgo } from "./reglas.js";
export { analizarDDL } from "./parser.js";
export { aplicarReglas } from "./reglas.js";

export const PENALIZACION: Record<Gravedad, number> = { alta: 10, media: 5, baja: 2 };
export const MAXIMO_POR_REGLA = 20;
export const AVISO_NOTA = "Esta nota cuenta señales del esquema; no mide la precisión de ningún modelo.";

export type Tramo = "pocas señales de riesgo" | "revisa los avisos" | "muchas señales de riesgo";

export interface Resultado {
  esquema: Esquema;
  hallazgos: Hallazgo[];
  nota: number;
  tramo: Tramo;
  avisos: string[];
}

export function calcularNota(hallazgos: Hallazgo[]): number {
  const porRegla = new Map<string, number>();
  for (const h of hallazgos) {
    porRegla.set(h.regla, (porRegla.get(h.regla) ?? 0) + PENALIZACION[h.gravedad]);
  }
  let total = 0;
  for (const resta of porRegla.values()) total += Math.min(resta, MAXIMO_POR_REGLA);
  return Math.max(0, 100 - total);
}

export function tramoDe(nota: number): Tramo {
  if (nota >= 80) return "pocas señales de riesgo";
  if (nota >= 50) return "revisa los avisos";
  return "muchas señales de riesgo";
}

export function lintarEsquema(sql: string, opciones: { dialecto?: Dialecto } = {}): Resultado {
  const esquema = analizarDDL(sql, opciones);
  const hallazgos = aplicarReglas(esquema);
  const avisos: string[] = [];
  if (esquema.tablas.length === 0) avisos.push("No se ha encontrado ningún CREATE TABLE.");
  for (const s of esquema.ignoradas) avisos.push(`Fuera de alcance, no analizada: ${s}`);
  for (const s of esquema.noEntendidas) avisos.push(`No entendida: ${s}`);
  const nota = esquema.tablas.length === 0 ? 0 : calcularNota(hallazgos);
  return { esquema, hallazgos, nota, tramo: tramoDe(nota), avisos };
}
