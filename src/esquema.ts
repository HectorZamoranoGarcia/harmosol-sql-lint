/** Modelo del esquema que produce el parser y consumen las reglas. */

export type Dialecto = "sqlite" | "postgres" | "mysql" | "desconocido";

export interface Referencia {
  tabla: string;
  columna: string | null;
}

export interface Columna {
  nombre: string;
  /** Comilla con la que se declaró (`"`, `` ` ``, `[`) o null si va sin citar. */
  citado: string | null;
  /** Tipo en minúsculas y normalizado, p. ej. `varchar(40)` o `double precision`. */
  tipo: string;
  esClavePrimaria: boolean;
  referencia: Referencia | null;
  comentario: string | null;
  check: string | null;
}

export interface ClaveForanea {
  columnas: string[];
  tabla: string;
  columnasRef: string[];
}

export interface Tabla {
  nombre: string;
  citado: string | null;
  columnas: Columna[];
  clavePrimaria: string[];
  foraneas: ClaveForanea[];
  checks: string[];
  comentario: string | null;
}

export interface Esquema {
  dialecto: Dialecto;
  tablas: Tabla[];
  /** Sentencias reconocidas pero fuera del alcance de la v1 (vistas, triggers…). */
  ignoradas: string[];
  /** Sentencias que el parser no ha sabido interpretar. */
  noEntendidas: string[];
}
