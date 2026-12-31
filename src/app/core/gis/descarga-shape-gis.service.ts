import { Injectable, inject } from "@angular/core";
import { HttpBackend, HttpClient } from "@angular/common/http";
import { firstValueFrom } from "rxjs";
import { transformExtent } from "ol/proj";
import type { Extent } from "ol/extent";

import { CapaGisId } from "./gis-config.model";
import { GisConfigService } from "./gis-config.service";
import { CapaConsultable, COLUMNAS_OCULTAS } from "./consulta-capas-gis.service";
import { WGS84 } from "./gis-proyeccion";
import { CapaShape, crearShapefile } from "../../shared/utils/shapefile";

export interface DescargaShape {
  /** Capas WMS de la pantalla; solo se descargan las visibles. */
  capasGis: CapaConsultable[];
  /** Capas dibujadas con datos del backend, ya recortadas a la vista. */
  capasLocales: CapaShape[];
  /** Vista del mapa, en la proyección del mapa. */
  extension: Extent;
  nombreArchivo: string;
}

export interface ResultadoDescargaShape {
  capas: string[];
}

interface PropiedadGeoServer {
  name: string;
  localType: string;
}

export interface DescripcionGeoServer {
  featureTypes?: { typeName: string; properties: PropiedadGeoServer[] }[];
}

export const TIPOS_GEOMETRIA = new Set([
  "Geometry", "Point", "MultiPoint", "LineString", "MultiLineString", "Polygon", "MultiPolygon",
]);

// Aunque la capa no declare sus atributos, estos datos personales no salen en el shape.
// Por la forma del nombre y no por la lista exacta: cada EPS los llama distinto
// (nrodocident, nuevo_num_documento_usuario, dniinspecencuestador, num_documento_enc…).
// Cubre número de documento, DNI, RUC, teléfono, celular, correo y los datos del encuestado o del familiar.
const PATRON_COLUMNA_PERSONAL =
  /(num|nro|nuevo).*doc|doc.*(num|nro)|dni|(^|_)ruc($|_)|telef|celular|correo|mail|encuestad|parentesco/i;

export function esColumnaPersonal(columna: string): boolean {
  return PATRON_COLUMNA_PERSONAL.test(columna);
}

@Injectable({ providedIn: "root" })
export class DescargaShapeGisService {
  private readonly gis = inject(GisConfigService);

  // Sin interceptores, por lo mismo que en ConsultaCapasGisService.
  private readonly http = new HttpClient(inject(HttpBackend));

  async descargar(descarga: DescargaShape): Promise<ResultadoDescargaShape> {
    // Se cargan recién aquí: las pantallas del mapa abren sin bajar el compresor.
    // file-saver exporta la función misma (CommonJS): en import() solo llega como default, no como { saveAs }.
    const [{ default: JSZip }, { default: saveAs }] = await Promise.all([import("jszip"), import("file-saver")]);
    const zip = new JSZip();
    const capas: string[] = [];

    const capasGis = this.capasGisVisibles(descarga.capasGis);
    if (capasGis.size > 0) {
      const columnas = await this.columnasPorCapa(Array.from(capasGis.keys()), capasGis);
      const filtros = this.filtrosPorCapa(descarga.capasGis);
      // Una petición por capa y todas a la vez: en una sola, GeoServer las arma una tras otra y el tiempo se suma.
      const contenidos = await Promise.all(
        Array.from(capasGis.keys(), (nombre) =>
          this.pedirShapeGeoServer(nombre, columnas.get(nombre)!, descarga.extension, filtros.get(nombre)),
        ),
      );
      for (const contenido of contenidos) await zip.loadAsync(contenido);
      capas.push(...Array.from(capasGis.values(), (rol) => this.gis.etiquetaCapa(rol)));
    }

    for (const capa of descarga.capasLocales) {
      if (capa.elementos.length === 0) continue;
      const archivos = crearShapefile(capa);
      for (const [extension, contenido] of Object.entries(archivos)) {
        zip.file(`${capa.nombre}.${extension}`, contenido);
      }
      capas.push(capa.nombre);
    }

    if (capas.length > 0) {
      const archivo = await zip.generateAsync({ type: "blob", compression: "DEFLATE" });
      saveAs(archivo, `${descarga.nombreArchivo}.zip`);
    }
    return { capas };
  }

  /** Nombres de las capas de GeoServer que entrarían en el shape, para mostrarlos antes de descargar. */
  etiquetasCapasGis(capas: CapaConsultable[]): string[] {
    return Array.from(this.capasGisVisibles(capas).values(), (rol) => this.gis.etiquetaCapa(rol));
  }

  // Por nombre de GeoServer: dos roles pueden apuntar a la misma capa publicada.
  private capasGisVisibles(capas: CapaConsultable[]): Map<string, CapaGisId> {
    const visibles = new Map<string, CapaGisId>();
    for (const { rol, capa } of capas) {
      const nombre = this.gis.capa(rol);
      if (nombre && capa.getVisible() && !visibles.has(nombre)) visibles.set(nombre, rol);
    }
    return visibles;
  }

  // El filtro que el usuario eligió en el panel de capas va en el parámetro CQL_FILTER de la capa WMS.
  private filtrosPorCapa(capas: CapaConsultable[]): Map<string, string> {
    const filtros = new Map<string, string>();
    for (const { rol, capa } of capas) {
      const filtro = capa.getSource()?.getParams()["CQL_FILTER"];
      const nombre = this.gis.capa(rol);
      if (nombre && filtro && capa.getVisible()) filtros.set(nombre, String(filtro));
    }
    return filtros;
  }

  private async pedirShapeGeoServer(nombre: string, columnas: string[], extension: Extent, filtro?: string): Promise<Blob> {
    const [minimoX, minimoY, maximoX, maximoY] = transformExtent(extension, this.gis.proyeccionMapa, WGS84);

    const parametros = new URLSearchParams({
      service: "WFS",
      version: "1.0.0",
      request: "GetFeature",
      typeName: nombre,
      outputFormat: "SHAPE-ZIP",
      propertyName: columnas.join(","),
    });
    // WFS no admite bbox y CQL_FILTER juntos: con filtro, el recorte a la vista va dentro del CQL.
    if (filtro) {
      const [geometria] = columnas;
      parametros.set(
        "CQL_FILTER",
        `BBOX(${geometria},${minimoX},${minimoY},${maximoX},${maximoY},'${WGS84}') AND (${filtro})`,
      );
    } else {
      parametros.set("bbox", `${minimoX},${minimoY},${maximoX},${maximoY},${WGS84}`);
    }
    const archivo = await firstValueFrom(
      this.http.get(`${this.gis.urlWfs()}?${parametros}`, { responseType: "blob" }),
    );

    // GeoServer responde 200 con un XML cuando falla (por ejemplo, sin conexiones libres a PostGIS).
    if (!archivo.type.includes("zip")) {
      const detalle = (await archivo.text()).match(/<ServiceException[^>]*>([\s\S]*?)<\/ServiceException>/)?.[1];
      throw new Error(detalle?.trim() || "GeoServer no devolvió el shape.");
    }
    return archivo;
  }

  /** Geometría principal más los atributos declarados de cada capa, para no sacar columnas internas ni datos personales. */
  private async columnasPorCapa(nombres: string[], capas: Map<string, CapaGisId>): Promise<Map<string, string[]>> {
    const parametros = new URLSearchParams({
      service: "WFS",
      version: "1.0.0",
      request: "DescribeFeatureType",
      typeName: nombres.join(","),
      outputFormat: "application/json",
    });
    const descripcion = await firstValueFrom(
      this.http.get<DescripcionGeoServer>(`${this.gis.urlWfs()}?${parametros}`),
    );

    const columnas = new Map<string, string[]>();
    for (const nombre of nombres) {
      const nombreSinWorkspace = nombre.split(":").pop();
      const propiedades =
        descripcion.featureTypes?.find((tipo) => tipo.typeName === nombreSinWorkspace)?.properties ?? [];
      const geometrias = propiedades.filter((propiedad) => TIPOS_GEOMETRIA.has(propiedad.localType));
      // Algunas tablas traen además un punto auxiliar de tipo genérico: se toma la geometría con tipo concreto.
      const geometria = geometrias.find((propiedad) => propiedad.localType !== "Geometry") ?? geometrias[0];
      if (!geometria) throw new Error(`La capa ${nombre} no tiene geometría publicada.`);

      const declarados = this.gis.consultaCapa(capas.get(nombre)!).atributos;
      const atributos = propiedades
        .filter((propiedad) => !TIPOS_GEOMETRIA.has(propiedad.localType))
        .map((propiedad) => propiedad.name)
        .filter((columna) =>
          declarados
            ? columna in declarados
            : !COLUMNAS_OCULTAS.has(columna.toLowerCase()) && !esColumnaPersonal(columna),
        );
      columnas.set(nombre, [geometria.name, ...atributos]);
    }
    return columnas;
  }
}
