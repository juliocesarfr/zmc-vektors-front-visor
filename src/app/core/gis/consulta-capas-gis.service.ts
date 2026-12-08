import { Injectable, inject } from "@angular/core";
import { HttpBackend, HttpClient } from "@angular/common/http";
import { forkJoin, Observable, of } from "rxjs";
import { catchError, map, switchMap } from "rxjs/operators";
import GeoJSON from "ol/format/GeoJSON";
import { get as obtenerProyeccion } from "ol/proj";
import type View from "ol/View";
import type TileLayer from "ol/layer/Tile";
import type TileWMS from "ol/source/TileWMS";
import type Geometry from "ol/geom/Geometry";
import type SimpleGeometry from "ol/geom/SimpleGeometry";
import type { Coordinate } from "ol/coordinate";
import type { Extent } from "ol/extent";
import type { ProjectionLike } from "ol/proj";

import { CapaGisId } from "./gis-config.model";
import { GisConfigService } from "./gis-config.service";
import { formatoFechaCorta } from "../../shared/utils/fechas.utils";

/**
 * Propiedad de una capa WMS que pide varias capas de GeoServer en la misma tesela: nombre (sin workspace) -> rol,
 * para que al hacer clic cada elemento salga con el rol de su capa y no con el de la fuente.
 */
export const PROPIEDAD_ROLES_POR_CAPA = "rolesPorCapa";

export interface CapaConsultable {
  rol: CapaGisId;
  capa: TileLayer<TileWMS>;
  /** Nombre con que la pantalla muestra la capa, si no es el de la EPS para ese rol. */
  etiqueta?: string;
}

export interface AtributoGis {
  etiqueta: string;
  valor: string;
}

/** Foto de una ficha, publicada como enlace en una columna de GeoServer. */
export interface FotoGis {
  etiqueta: string;
  url: string;
}

/** Un valor por el que se puede filtrar una capa, con todas las formas en que está escrito en GeoServer. */
export interface ValorFiltroCapa {
  etiqueta: string;
  /** Como están guardados (con espacios de más, por ejemplo): el filtro CQL compara el texto exacto. */
  valoresOriginales: string[];
  cantidad: number;
  /** Elementos con la columna vacía o nula. */
  sinDato: boolean;
}

export const ETIQUETA_SIN_DATO = "(Sin dato)";

// En CQL, la condición que deja pasar todo: va en el lugar de las capas sin filtro.
const SIN_FILTRO_CQL = "INCLUDE";

/** Condición CQL para dejar en la capa solo los elementos con ese valor en la columna. */
export function condicionCql(campo: string, valor: ValorFiltroCapa): string {
  if (valor.sinDato) return `(${campo} IS NULL OR ${campo} = '')`;
  // Las comillas simples se duplican: el valor va dentro de un filtro CQL.
  const textos = valor.valoresOriginales.map((texto) => `'${texto.replace(/'/g, "''")}'`);
  return `${campo} IN (${textos.join(",")})`;
}

/** Curva de nivel con su cota en metros. */
export interface CurvaNivel {
  elevacion: number;
  geometria: Geometry;
}

export interface ElementoGis {
  rol: CapaGisId;
  /** Rótulo de la capa ("Válvulas"). */
  capa: string;
  /** Identificador del elemento ("E0898TPV01"); si la capa no lo tiene, el rótulo de la capa. */
  titulo: string;
  atributos: AtributoGis[];
  /** Fotos de la ficha (fachada, medidor, tapa…); vacío si la capa no las declara. */
  fotos: FotoGis[];
  /** En la proyección del mapa, para resaltarlo. */
  geometria?: Geometry;
}

// Cuántos códigos de cliente van en cada CQL `IN (...)`: más largo y algunos GeoServer cortan la URL.
const CODIGOS_POR_PEDIDO_LOTES = 100;

interface RespuestaGeoServer {
  features?: any[];
  crs?: { properties?: { name?: string } };
}

const MAXIMO_ELEMENTOS = 10;
// Puntos que se traen de cada capa dentro de un lote clicado (un lote con muchos departamentos o conexiones).
const MAXIMO_PUNTOS_EN_LOTE = 50;
// Fichas que se revisan por suministro para elegir la más reciente.
const FICHAS_POR_CLIENTE = 20;

// Píxeles de tolerancia alrededor del clic: una válvula o punto de usuario necesita margen para acertarle al clic.
const TOLERANCIA_PX = 12;

// Solo se ocultan cuando la capa no declara sus atributos en CONFIG_EPS.
export const COLUMNAS_OCULTAS = new Set([
  "geom", "the_geom", "geometry", "shape", "bbox", "id_prov", "id_dist", "minorloss",
  "roughness", "hor_reg", "plano_pdf", "plano_dwg", "plano_dxf", "doc_adicional",
]);

// Traduce al español los nombres de columnas GIS en inglés o abreviados cuando la capa no declara `atributos`.
const ETIQUETAS_ATRIBUTOS_ES: Record<string, string> = {
  id: "ID",
  objectid: "ID de objeto",
  globalid: "ID global",
  departmentcode: "Cód. departamento",
  department: "Departamento",
  provincecode: "Cód. provincia",
  province: "Provincia",
  districtcode: "Cód. distrito",
  district: "Distrito",
  ubigeo: "Ubigeo",
  zonecode: "Cód. zona",
  zone: "Zona",
  sectorcode: "Cód. sector",
  sector: "Sector",
  squarecode: "Cód. manzana",
  square: "Manzana",
  blockcode: "Cód. manzana",
  parcelcode: "Cód. lote",
  parcel: "Lote",
  lotcode: "Cód. lote",
  lotecode: "Cód. lote",
  sublotecode: "Cód. sublote",
  sublotcode: "Cód. sublote",
  sublote: "Sublote",
  catastral: "Cód. catastral",
  cadastral: "Cód. catastral",
  cupcode: "Cód. CUP",
  suministro: "Suministro",
  ownedby: "Propietario",
  owner: "Propietario",
  managedby: "Administrado por",
  locality: "Localidad",
  urbanization: "Urbanización",
  urbancode: "Cód. urbanización",
  street: "Calle / Vía",
  streetname: "Nombre de vía",
  streetcode: "Cód. vía",
  roadname: "Nombre de vía",
  roadcode: "Cód. vía",
  address: "Dirección",
  housenumber: "Nro. municipal",
  doornumber: "Nro. puerta",
  municipalnumber: "Nro. municipal",
  area: "Área",
  shapearea: "Área",
  starea: "Área",
  perimeter: "Perímetro",
  shapeleng: "Perímetro",
  shapelength: "Perímetro",
  stlength: "Perímetro",
  length: "Longitud",
  diameter: "Diámetro",
  material: "Material",
  status: "Estado",
  state: "Estado",
  type: "Tipo",
  name: "Nombre",
  description: "Descripción",
  code: "Código",
  enabled: "Habilitado",
  active: "Activo",
  comments: "Observaciones",
  notes: "Notas",
  observation: "Observación",
  createdby: "Creado por",
  createuser: "Creado por",
  createddate: "Fecha de creación",
  createdat: "Fecha de creación",
  lastupdate: "Última actualización",
  updatedat: "Última actualización",
  modifieddate: "Última actualización",
  updatedby: "Modificado por",
  lasteditor: "Modificado por",
};

const PRIORIDAD_POLIGONO = 2;

// Medio lado del cuadrito que se busca alrededor del punto del cliente: unos 2 m.
const MARGEN_PUNTO_PREDIO_GRADOS = 0.00002;
const MARGEN_PUNTO_PREDIO_METROS = 2;
const MAXIMO_LOTES_EN_PUNTO = 5;

// Un área de varios kilómetros traería decenas de megas de curvas: con este tope el relieve sigue bien formado.
const MAXIMO_CURVAS_EN_AREA = 4000;
// Cada EPS nombra distinto el campo de la cota; se toma el primero de estos que traiga un número.
const CAMPOS_ELEVACION = ["elevation", "elevacion", "elev", "cota", "altura", "contour", "z"];

// Un punto encima de una línea o de un lote es casi siempre lo que el usuario quiso tocar.
const PRIORIDAD_GEOMETRIA: Record<string, number> = {
  Point: 0,
  MultiPoint: 0,
  LineString: 1,
  MultiLineString: 1,
  Polygon: PRIORIDAD_POLIGONO,
  MultiPolygon: PRIORIDAD_POLIGONO,
};

const FECHA_ISO = /^\d{4}-\d{2}-\d{2}(Z|T[\d:.]+Z?)?$/;

@Injectable({ providedIn: "root" })
export class ConsultaCapasGisService {
  private readonly gis = inject(GisConfigService);
  private readonly formatoGeoJson = new GeoJSON();

  // Sin interceptores: el del host pondría el token del ERP en una petición a GeoServer,
  // forzaría un preflight CORS y un 401 de GeoServer cerraría la sesión.
  private readonly http = new HttpClient(inject(HttpBackend));

  /**
   * Valores distintos de una columna de la capa, del más frecuente al menos, para armar su filtro.
   * Se pide solo esa columna (sin geometría): con las diez mil tuberías de una EPS pesa menos de un mega.
   */
  valoresDeCampo(rol: CapaGisId, campo: string): Observable<ValorFiltroCapa[]> {
    const url = this.gis.urlGetFeature(rol, undefined, { propertyName: campo });
    if (!url) return of([]);

    return this.http.get<RespuestaGeoServer>(url).pipe(
      map((respuesta) => {
        const porEtiqueta = new Map<string, ValorFiltroCapa>();
        for (const elemento of respuesta.features ?? []) {
          const original = elemento?.properties?.[campo];
          const texto = original == null ? "" : String(original);
          // Agrupa "BUZON" con "BUZON ": son el mismo tipo escrito con un espacio de más.
          const etiqueta = texto.replace(/\s+/g, " ").trim().toUpperCase();
          let valor = porEtiqueta.get(etiqueta);
          if (!valor) {
            valor = { etiqueta: etiqueta || ETIQUETA_SIN_DATO, valoresOriginales: [], cantidad: 0, sinDato: !etiqueta };
            porEtiqueta.set(etiqueta, valor);
          }
          valor.cantidad++;
          if (etiqueta && !valor.valoresOriginales.includes(texto)) valor.valoresOriginales.push(texto);
        }
        return Array.from(porEtiqueta.values()).sort(
          (primero, segundo) => Number(primero.sinDato) - Number(segundo.sinDato) || segundo.cantidad - primero.cantidad,
        );
      }),
      catchError((error) => {
        console.warn("[GIS] No se pudieron leer los valores para filtrar la capa.", error);
        return of([]);
      }),
    );
  }

  /**
   * Pregunta a GeoServer qué hay bajo el clic en las capas WMS visibles, con una sola
   * petición GetFeatureInfo. Devuelve primero lo más cercano al clic.
   */
  consultarPunto(
    capas: CapaConsultable[],
    coordenada: Coordinate,
    vista: View,
  ): Observable<ElementoGis[]> {
    const visibles = capas.filter(({ capa }) => capa.getVisible() && capa.getSource());
    if (visibles.length === 0) return of([]);

    const rolPorNombre = new Map<string, CapaGisId>();
    const nombres: string[] = [];
    // Un filtro por capa, en el mismo orden que `nombres`: así lo pide GeoServer cuando se consultan varias.
    const filtros: string[] = [];
    for (const { rol, capa } of visibles) {
      const parametros = capa.getSource()!.getParams();
      const nombresCapa = String(parametros["LAYERS"] ?? "")
        .split(",")
        .filter(Boolean);
      for (const nombre of nombresCapa) {
        nombres.push(nombre);
        filtros.push(parametros["CQL_FILTER"] ? String(parametros["CQL_FILTER"]) : SIN_FILTRO_CQL);
        const rolesDeLaCapa = capa.get(PROPIEDAD_ROLES_POR_CAPA) as Record<string, CapaGisId> | undefined;
        rolPorNombre.set(this.sinWorkspace(nombre), rolesDeLaCapa?.[this.sinWorkspace(nombre)] ?? rol);
      }
    }
    if (nombres.length === 0) return of([]);

    const capasTexto = nombres.join(",");
    const url = visibles[0].capa.getSource()!.getFeatureInfoUrl(
      coordenada,
      vista.getResolution()!,
      vista.getProjection(),
      {
        LAYERS: capasTexto,
        QUERY_LAYERS: capasTexto,
        // El estilo propio de la primera capa solo nombra a esa capa: con él GeoServer no consulta las demás.
        SLD_BODY: undefined,
        // Lo mismo con su filtro: cada capa lleva el suyo, para no mostrar al clic lo que el filtro ocultó.
        CQL_FILTER: filtros.some((filtro) => filtro !== SIN_FILTRO_CQL) ? filtros.join(";") : undefined,
        INFO_FORMAT: "application/json",
        FEATURE_COUNT: MAXIMO_ELEMENTOS,
        BUFFER: TOLERANCIA_PX,
      },
    );
    if (!url) return of([]);

    return this.http.get<RespuestaGeoServer>(url).pipe(
      map((respuesta) => {
        const proyeccionDatos = respuesta.crs?.properties?.name;
        const elementos = (respuesta.features ?? [])
          .map((elemento) =>
            this.aElementoGis(elemento, rolPorNombre, proyeccionDatos, vista.getProjection()),
          )
          .filter((elemento) => this.contieneSiEsPoligono(elemento, coordenada));
        return this.ordenarPorCercania(elementos, coordenada);
      }),
      switchMap((elementos) =>
        this.agregarPuntosDelLote(elementos, nombres, filtros, rolPorNombre, vista.getProjection()),
      ),
      map((elementos) => this.titulosUnicos(elementos)),
      catchError((error) => {
        console.warn("[GIS] No se pudo consultar GetFeatureInfo.", error);
        return of([]);
      }),
    );
  }

  /** Polígono del lote de un cliente, en la proyección del mapa. `undefined` si la EPS no lo publica o no existe. */
  buscarPredioDeCliente(
    codcliente: string,
    proyeccionMapa: string,
  ): Observable<Geometry | undefined> {
    const { campoCliente } = this.gis.consultaCapa("lotes");
    // Solo dígitos: el código va dentro de un filtro CQL.
    if (!campoCliente || !/^\d+$/.test(codcliente)) return of(undefined);

    const url = this.gis.urlGetFeature("lotes", `${campoCliente}=${codcliente}`, {
      srsName: proyeccionMapa,
      maxFeatures: "1",
    });
    if (!url) return of(undefined);

    return this.http.get<RespuestaGeoServer>(url).pipe(
      map((respuesta) =>
        this.leerGeometria(
          respuesta.features?.[0]?.geometry,
          respuesta.crs?.properties?.name,
          proyeccionMapa,
        ),
      ),
      catchError((error) => {
        console.warn("[GIS] No se pudo ubicar el predio del cliente.", error);
        return of(undefined);
      }),
    );
  }

  /**
   * Polígonos de los lotes de varios clientes, por código, en la proyección del mapa.
   * Vacío si la EPS no publica el código de cliente en sus lotes.
   */
  buscarPrediosDeClientes(codigos: string[], proyeccionMapa: string): Observable<Map<string, Geometry>> {
    const { campoCliente } = this.gis.consultaCapa("lotes");
    // Solo dígitos: los códigos van dentro de un filtro CQL.
    const validos = [...new Set(codigos.filter((codigo) => /^\d+$/.test(codigo)))];
    if (!campoCliente || validos.length === 0) return of(new Map());

    const tandas: string[][] = [];
    for (let inicio = 0; inicio < validos.length; inicio += CODIGOS_POR_PEDIDO_LOTES) {
      tandas.push(validos.slice(inicio, inicio + CODIGOS_POR_PEDIDO_LOTES));
    }

    const pedidos = tandas.map((tanda) => {
      const url = this.gis.urlGetFeature("lotes", `${campoCliente} IN (${tanda.join(",")})`, {
        srsName: proyeccionMapa,
        maxFeatures: String(tanda.length * 2),
      });
      if (!url) return of<RespuestaGeoServer>({});
      return this.http.get<RespuestaGeoServer>(url).pipe(
        catchError((error) => {
          console.warn("[GIS] No se pudieron traer los lotes de los clientes.", error);
          return of<RespuestaGeoServer>({});
        }),
      );
    });

    return forkJoin(pedidos).pipe(
      map((respuestas) => {
        const lotes = new Map<string, Geometry>();
        for (const respuesta of respuestas) {
          for (const lote of respuesta.features ?? []) {
            const codigo = String(lote?.properties?.[campoCliente] ?? "").trim();
            const geometria = this.leerGeometria(lote?.geometry, respuesta.crs?.properties?.name, proyeccionMapa);
            if (codigo && geometria && !lotes.has(codigo)) lotes.set(codigo, geometria);
          }
        }
        return lotes;
      }),
    );
  }

  /**
   * Lote que contiene el punto del cliente, para las EPS cuyos lotes no guardan el código de cliente (021).
   * Se filtra con `bbox` y no con CQL porque el nombre del campo de geometría cambia en cada EPS.
   */
  buscarPredioEnPunto(coordenada: Coordinate, proyeccionMapa: string): Observable<Geometry | undefined> {
    const margen = obtenerProyeccion(proyeccionMapa)?.getUnits() === "degrees"
      ? MARGEN_PUNTO_PREDIO_GRADOS
      : MARGEN_PUNTO_PREDIO_METROS;
    const [x, y] = coordenada;
    const url = this.gis.urlGetFeature("lotes", undefined, {
      srsName: proyeccionMapa,
      maxFeatures: String(MAXIMO_LOTES_EN_PUNTO),
      bbox: [x - margen, y - margen, x + margen, y + margen, proyeccionMapa].join(","),
    });
    if (!url) return of(undefined);

    return this.http.get<RespuestaGeoServer>(url).pipe(
      map((respuesta) => {
        const lotes = (respuesta.features ?? [])
          .map((lote) => this.leerGeometria(lote?.geometry, respuesta.crs?.properties?.name, proyeccionMapa))
          .filter((geometria): geometria is Geometry => !!geometria);
        // Un punto sobre el lindero toca dos lotes: se prefiere el que lo contiene.
        return lotes.find((geometria) => geometria.intersectsCoordinate(coordenada)) ?? lotes[0];
      }),
      catchError((error) => {
        console.warn("[GIS] No se pudo ubicar el lote del punto del cliente.", error);
        return of(undefined);
      }),
    );
  }

  /**
   * Curvas de nivel que cruzan la extensión. Se descartan las de cota 0 o sin cota:
   * vienen así de los planos importados y hundirían el terreno.
   */
  buscarCurvasDeNivel(extension: Extent, proyeccionMapa: string): Observable<CurvaNivel[]> {
    const url = this.gis.urlGetFeature("curvasNivel", undefined, {
      srsName: proyeccionMapa,
      maxFeatures: String(MAXIMO_CURVAS_EN_AREA),
      bbox: [...extension, proyeccionMapa].join(","),
    });
    if (!url) return of([]);

    return this.http.get<RespuestaGeoServer>(url).pipe(
      map((respuesta) =>
        (respuesta.features ?? [])
          .map((curva) => ({
            elevacion: this.elevacionDe(curva?.properties),
            geometria: this.leerGeometria(curva?.geometry, respuesta.crs?.properties?.name, proyeccionMapa),
          }))
          .filter((curva): curva is CurvaNivel => curva.elevacion > 0 && !!curva.geometria),
      ),
      catchError((error) => {
        console.warn("[GIS] No se pudo traer las curvas de nivel.", error);
        return of([]);
      }),
    );
  }

  /** Tramos de la calle con ese nombre en la capa de calles. Vacío si la EPS no declara el campo del nombre. */
  buscarCalle(nombre: string, proyeccionMapa: string): Observable<Geometry[]> {
    const { campoTitulo } = this.gis.consultaCapa("calles");
    const texto = nombre.trim();
    if (!campoTitulo || !texto) return of([]);

    const normalizado = normalizarSinTildes(texto);
    // GeoServer puede guardar tildes (ej. "CIRCUNVALACIÓN") mientras Sysco busca sin tildes ("CIRCUNVALACION"):
    // reemplazamos vocales por `_` en el ILIKE y filtramos exacto sin tildes sobre los tramos devueltos.
    const patronCql = normalizado
      .replace(/'/g, "''")
      .replace(/[aeiou]/g, "_")
      .replace(/\s+/g, "%");
    const filtro = `${campoTitulo} ILIKE '%${patronCql}%'`;
    const url = this.gis.urlGetFeature("calles", filtro, { srsName: proyeccionMapa });
    if (!url) return of([]);

    return this.http.get<RespuestaGeoServer>(url).pipe(
      map((respuesta) =>
        (respuesta.features ?? [])
          .filter((tramo) => {
            const valor = tramo?.properties?.[campoTitulo];
            return typeof valor === "string" && normalizarSinTildes(valor).includes(normalizado);
          })
          .map((tramo) => this.leerGeometria(tramo?.geometry, respuesta.crs?.properties?.name, proyeccionMapa))
          .filter((geometria): geometria is Geometry => !!geometria),
      ),
      catchError((error) => {
        console.warn("[GIS] No se pudo ubicar la calle.", error);
        return of([]);
      }),
    );
  }

  // GeoServer identifica cada elemento como "<capa>.<id>", sin el workspace.
  private aElementoGis(
    elemento: any,
    rolPorNombre: Map<string, CapaGisId>,
    proyeccionDatos: string | undefined,
    proyeccionMapa: ProjectionLike,
  ): ElementoGis {
    const nombreCapa = String(elemento?.id ?? "").replace(/\.[^.]*$/, "");
    const rol = rolPorNombre.get(nombreCapa) ?? nombreCapa;
    const propiedades: Record<string, unknown> = elemento?.properties ?? {};
    const etiquetaCapa = rolPorNombre.has(nombreCapa) ? this.gis.etiquetaCapa(rol) : nombreCapa;
    const { campoTitulo } = this.gis.consultaCapa(rol);
    const identificador = campoTitulo ? this.formatearValor(propiedades[campoTitulo]) : "";

    return {
      rol,
      capa: etiquetaCapa,
      titulo: identificador || etiquetaCapa,
      atributos: this.atributosVisibles(rol, propiedades),
      fotos: this.fotosDe(rol, propiedades),
      geometria: this.leerGeometria(elemento?.geometry, proyeccionDatos, proyeccionMapa),
    };
  }

  /** Fotos declaradas de la capa que traen un enlace válido. */
  private fotosDe(rol: CapaGisId, propiedades: Record<string, unknown>): FotoGis[] {
    const fotos = this.gis.consultaCapa(rol).fotos ?? {};
    return Object.entries(fotos)
      .map(([campo, etiqueta]) => ({ etiqueta, url: String(propiedades[campo] ?? "").trim() }))
      .filter((foto) => /^https?:\/\//i.test(foto.url));
  }

  /**
   * Fotos de las fichas de un cliente (predio por su suministro, y agua y alcantarillado por el número de ficha).
   * Vacío si la EPS no declara fotos o el cliente no tiene ficha.
   */
  fotosDeCliente(codcliente: string): Observable<FotoGis[]> {
    const ficha = this.gis.consultaCapa("centroideFicha");
    if (!ficha.campoCliente || !ficha.fotos || !/^\d+$/.test(codcliente)) return of([]);

    const campoFicha = ficha.campoFicha ?? ficha.campoTitulo;
    const columnasPredio = [
      ...Object.keys(ficha.fotos),
      ...(campoFicha ? [campoFicha] : []),
      ...(ficha.campoFecha ? [ficha.campoFecha] : []),
    ];
    const url = this.gis.urlGetFeature("centroideFicha", `${ficha.campoCliente}='${codcliente}'`, {
      propertyName: columnasPredio.join(","),
      maxFeatures: String(FICHAS_POR_CLIENTE),
    });
    if (!url) return of([]);

    return this.http.get<RespuestaGeoServer>(url).pipe(
      switchMap((respuesta) => {
        // Un suministro puede tener varias fichas: se toman las fotos de la más reciente.
        const fichas = (respuesta.features ?? []).map((elemento) => elemento?.properties ?? {});
        const campoFecha = ficha.campoFecha;
        if (campoFecha) fichas.sort((a, b) => String(b[campoFecha] ?? "").localeCompare(String(a[campoFecha] ?? "")));
        const propiedades = fichas[0] ?? {};
        const fotosPredio = this.fotosDe("centroideFicha", propiedades);
        const numeroFicha = campoFicha ? String(propiedades[campoFicha] ?? "").trim() : "";
        if (!numeroFicha) return of(fotosPredio);
        const conexiones = (["fichaAgua", "fichaAlcantarillado"] as CapaGisId[]).map((rol) =>
          this.fotosDeConexion(rol, numeroFicha).pipe(
            switchMap((fotos) => (fotos.length ? of(fotos) : this.fotosDeConexionPorCliente(rol, codcliente))),
          ),
        );
        return forkJoin(conexiones).pipe(map((listas) => [...fotosPredio, ...listas.flat()]));
      }),
      catchError((error) => {
        console.warn("[GIS] No se pudieron traer las fotos del cliente.", error);
        return of([]);
      }),
    );
  }

  private fotosDeConexion(rol: CapaGisId, numeroFicha: string): Observable<FotoGis[]> {
    const consulta = this.gis.consultaCapa(rol);
    const campo = consulta.campoFicha ?? consulta.campoTitulo;
    if (!consulta.fotos || !campo || !this.gis.tieneCapa(rol)) return of([]);
    const url = this.gis.urlGetFeature(rol, `${campo}='${numeroFicha.replace(/'/g, "''")}'`, {
      propertyName: Object.keys(consulta.fotos).join(","),
      maxFeatures: "1",
    });
    if (!url) return of([]);
    return this.http.get<RespuestaGeoServer>(url).pipe(
      map((respuesta) => this.fotosDe(rol, respuesta.features?.[0]?.properties ?? {})),
      catchError(() => of([])),
    );
  }

  /** Fotos de la ficha de agua o alcantarillado más reciente del cliente, cuando no comparte número con la del predio. */
  private fotosDeConexionPorCliente(rol: CapaGisId, codcliente: string): Observable<FotoGis[]> {
    const consulta = this.gis.consultaCapa(rol);
    const campo = consulta.campoFicha ?? consulta.campoTitulo;
    if (!consulta.fichaEmpiezaConCliente || !consulta.fotos || !campo || !this.gis.tieneCapa(rol)) return of([]);
    const prefijo = `${codcliente.replace(/^0+/, "")}_`;
    if (prefijo === "_") return of([]);
    const columnas = [...Object.keys(consulta.fotos), campo, ...(consulta.campoFecha ? [consulta.campoFecha] : [])];
    // En LIKE el guion bajo vale por cualquier carácter: el prefijo exacto se comprueba después.
    const url = this.gis.urlGetFeature(rol, `${campo} LIKE '${prefijo}%'`, {
      propertyName: columnas.join(","),
      maxFeatures: String(FICHAS_POR_CLIENTE),
    });
    if (!url) return of([]);
    return this.http.get<RespuestaGeoServer>(url).pipe(
      map((respuesta) => {
        const campoFecha = consulta.campoFecha;
        const fichas = (respuesta.features ?? [])
          .map((elemento) => elemento?.properties ?? {})
          .filter((propiedades) => String(propiedades[campo] ?? "").startsWith(prefijo));
        if (campoFecha) fichas.sort((a, b) => String(b[campoFecha] ?? "").localeCompare(String(a[campoFecha] ?? "")));
        return this.fotosDe(rol, fichas[0] ?? {});
      }),
      catchError(() => of([])),
    );
  }

  // Si GeoServer responde en una proyección que OpenLayers no conoce, el elemento se muestra sin resaltarlo.
  private leerGeometria(
    geometria: unknown,
    proyeccionDatos: string | undefined,
    proyeccionMapa: ProjectionLike,
  ): Geometry | undefined {
    const proyeccionNormalizada = normalizarProyeccion(proyeccionDatos);
    if (!geometria || (proyeccionNormalizada && !obtenerProyeccion(proyeccionNormalizada))) return undefined;
    try {
      return this.formatoGeoJson.readGeometry(geometria, {
        dataProjection: proyeccionNormalizada ?? proyeccionMapa,
        featureProjection: proyeccionMapa,
      }) ?? undefined;
    } catch {
      return undefined;
    }
  }

  private elevacionDe(propiedades: Record<string, unknown> | undefined): number {
    if (!propiedades) return 0;
    const campos = Object.keys(propiedades);
    for (const nombre of CAMPOS_ELEVACION) {
      const campo = campos.find((clave) => clave.toLowerCase() === nombre);
      const valor = campo === undefined ? NaN : Number(propiedades[campo]);
      if (Number.isFinite(valor)) return valor;
    }
    return 0;
  }

  /**
   * Si el clic cayó en un lote, agrega los puntos de las capas visibles (fichas, conexiones, usuarios) que están
   * dentro de ese lote: con la tolerancia del clic solo llegaba el punto más cercano y los demás del lote no se veían.
   */
  private agregarPuntosDelLote(
    elementos: ElementoGis[],
    nombres: string[],
    filtros: string[],
    rolPorNombre: Map<string, CapaGisId>,
    proyeccionMapa: ProjectionLike,
  ): Observable<ElementoGis[]> {
    const lote = elementos.find(
      (elemento) => elemento.rol === "lotes" && PRIORIDAD_GEOMETRIA[elemento.geometria?.getType() ?? ""] === PRIORIDAD_POLIGONO,
    );
    const nombreLotes = this.sinWorkspace(this.gis.capa("lotes") ?? "");
    const capasDePuntos = nombres
      .map((nombre, posicion) => ({ nombre, filtro: filtros[posicion] }))
      .filter(({ nombre }) => this.sinWorkspace(nombre) !== nombreLotes);
    if (!lote?.geometria || capasDePuntos.length === 0) return of(elementos);

    const geometriaLote = lote.geometria;
    const codigoProyeccion = obtenerProyeccion(proyeccionMapa)?.getCode() ?? String(proyeccionMapa);
    const [minimoX, minimoY, maximoX, maximoY] = geometriaLote.getExtent();
    const campoGeometria = this.gis.otraCiudadActiva?.zonaTrabajo.campoGeometria ?? this.gis.config.zonaTrabajo?.campoGeometria;

    const pedidos = capasDePuntos.map(({ nombre, filtro }) => {
      const parametros = new URLSearchParams({
        service: "WFS",
        version: "1.0.0",
        request: "GetFeature",
        typeName: nombre,
        outputFormat: "application/json",
        srsName: codigoProyeccion,
        maxFeatures: String(MAXIMO_PUNTOS_EN_LOTE),
      });
      const caja = `${minimoX},${minimoY},${maximoX},${maximoY}`;
      // WFS no acepta bbox y CQL_FILTER juntos: con el filtro de la capa, el recuadro del lote va dentro del CQL.
      if (filtro !== SIN_FILTRO_CQL && campoGeometria) {
        parametros.set("CQL_FILTER", `BBOX(${campoGeometria},${caja},'${codigoProyeccion}') AND (${filtro})`);
      } else {
        parametros.set("bbox", `${caja},${codigoProyeccion}`);
      }
      return this.http.get<RespuestaGeoServer>(`${this.gis.urlWfs()}?${parametros}`).pipe(
        catchError(() => of<RespuestaGeoServer>({})),
      );
    });

    return forkJoin(pedidos).pipe(
      map((respuestas) => {
        const ya = new Set(elementos.map((elemento) => this.claveElemento(elemento)));
        const nuevos: ElementoGis[] = [];
        for (const respuesta of respuestas) {
          const proyeccionDatos = respuesta.crs?.properties?.name;
          for (const elemento of respuesta.features ?? []) {
            const elementoGis = this.aElementoGis(elemento, rolPorNombre, proyeccionDatos, proyeccionMapa);
            const geometria = elementoGis.geometria;
            if (!geometria || PRIORIDAD_GEOMETRIA[geometria.getType()] !== 0) continue;
            const punto = (geometria as SimpleGeometry).getFirstCoordinate();
            if (!geometriaLote.intersectsCoordinate(punto)) continue;
            const clave = this.claveElemento(elementoGis);
            if (ya.has(clave)) continue;
            ya.add(clave);
            nuevos.push(elementoGis);
          }
        }
        // Los puntos primero (como en el clic), luego el lote.
        const puntos = elementos.filter((elemento) => elemento !== lote);
        return [...puntos, ...nuevos, lote];
      }),
      catchError(() => of(elementos)),
    );
  }

  // Mismo elemento si es de la misma capa y está en el mismo lugar (a centímetros).
  private claveElemento(elemento: ElementoGis): string {
    const coordenada = elemento.geometria ? elemento.geometria.getClosestPoint([0, 0]) : [];
    return `${elemento.rol}|${elemento.titulo}|${coordenada.map((valor) => valor.toFixed(7)).join(",")}`;
  }

  // La tolerancia sirve para atinarle a un punto o a una línea; en un polígono traería al lote vecino.
  private contieneSiEsPoligono(elemento: ElementoGis, coordenada: Coordinate): boolean {
    const geometria = elemento.geometria;
    if (!geometria || PRIORIDAD_GEOMETRIA[geometria.getType()] !== PRIORIDAD_POLIGONO) return true;
    return geometria.intersectsCoordinate(coordenada);
  }

  private ordenarPorCercania(elementos: ElementoGis[], coordenada: Coordinate): ElementoGis[] {
    const prioridad = (elemento: ElementoGis) =>
      PRIORIDAD_GEOMETRIA[elemento.geometria?.getType() ?? ""] ?? 3;
    const distancia = (elemento: ElementoGis) => {
      if (!elemento.geometria) return Infinity;
      const [x, y] = elemento.geometria.getClosestPoint(coordenada);
      return (x - coordenada[0]) ** 2 + (y - coordenada[1]) ** 2;
    };
    return [...elementos].sort(
      (a, b) => prioridad(a) - prioridad(b) || distancia(a) - distancia(b),
    );
  }

  // Dos tuberías sin código saldrían como "Tuberías" y "Tuberías": se numeran para distinguir las pestañas.
  private titulosUnicos(elementos: ElementoGis[]): ElementoGis[] {
    const vistos = new Map<string, number>();
    return elementos.map((elemento) => {
      const veces = (vistos.get(elemento.titulo) ?? 0) + 1;
      vistos.set(elemento.titulo, veces);
      return veces === 1 ? elemento : { ...elemento, titulo: `${elemento.titulo} (${veces})` };
    });
  }

  private atributosVisibles(
    rol: CapaGisId,
    propiedades: Record<string, unknown>,
  ): AtributoGis[] {
    const { atributos } = this.gis.consultaCapa(rol);
    const columnas = atributos
      ? Object.entries(atributos)
      : Object.keys(propiedades)
          .filter((columna) => !COLUMNAS_OCULTAS.has(columna.toLowerCase()))
          .map((columna) => [columna, this.etiquetaAtributo(columna)] as const);

    return columnas
      .map(([columna, etiqueta]) => ({ etiqueta, valor: this.formatearValor(propiedades[columna]) }))
      .filter((atributo) => atributo.valor !== "");
  }

  private etiquetaAtributo(columna: string): string {
    const clave = columna.toLowerCase().replace(/[\s_-]+/g, "");
    return ETIQUETAS_ATRIBUTOS_ES[clave] ?? this.gis.etiquetaCapa(columna);
  }

  private formatearValor(valor: unknown): string {
    if (valor === null || valor === undefined || typeof valor === "object") return "";
    if (typeof valor === "boolean") return valor ? "Sí" : "No";
    if (typeof valor === "number") {
      return Number.isInteger(valor) ? String(valor) : valor.toFixed(2);
    }
    const texto = String(valor).trim();
    return FECHA_ISO.test(texto) ? formatoFechaCorta(texto) : texto;
  }

  private sinWorkspace(nombre: string): string {
    return nombre.includes(":") ? nombre.split(":")[1] : nombre;
  }
}

function normalizarSinTildes(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function normalizarProyeccion(crs: string | undefined): string | undefined {
  if (!crs) return undefined;
  const match = /EPSG:+(\d+)$/i.exec(crs.trim());
  return match ? `EPSG:${match[1]}` : crs;
}
