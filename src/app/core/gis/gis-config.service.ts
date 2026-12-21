import { Injectable, inject } from "@angular/core";
import { Observable, forkJoin, of } from "rxjs";
import { catchError, map, shareReplay, tap } from "rxjs/operators";
import { ConsulGenericService } from "@host/_servicios/consultaGeneral/consul-generic.service";
import { ControlImgService } from "@host/_servicios/procesar-img/control-img.service";

import {
  CapaGisId,
  CapasTecnicasGis,
  CiudadGis,
  ConsultaCapaGis,
  FiltroCapaGis,
  OrtofotoGis,
  GisEpsConfig,
  GisVistaConfig,
  SimboloCapaGis,
} from "./gis-config.model";
import {
  CONFIG_EPS,
  configSinCapas,
  ETIQUETAS_POR_DEFECTO,
  VISTA_POR_DEFECTO,
  ZOOM_POR_DEFECTO,
} from "./eps-config.data";
import { setProyeccionMapa } from "./gis-proyeccion";
import { crearSld } from "../../shared/mapa/estilo-sld";

export interface CapaGisUi {
  id: CapaGisId;
  label: string;
  /** Nombre calificado con el workspace, listo para el parámetro `LAYERS`. */
  capa: string;
}

@Injectable({ providedIn: "root" })
export class GisConfigService {
  private readonly consulGenericService = inject(ConsulGenericService);
  readonly controlImg = inject(ControlImgService);

  private peticion$?: Observable<GisEpsConfig>;

  // Vacía hasta que `cargar()` resuelva: no hay configuración genérica válida para todas las EPS.
  private actual: GisEpsConfig = configSinCapas("", "", "");

  private centroEmpresa?: [number, number];

  // Combina el `ccodeps` de la empresa (CONFIG_EPS) con el GeoServer del backend. Se cachea en la sesión.
  cargar(): Observable<GisEpsConfig> {
    if (!this.peticion$) {
      this.peticion$ = forkJoin({
        empresa: this.consulGenericService.getdatosEmpresa().pipe(
          catchError(() => {
            console.warn(
              "[GIS] No se pudo obtener los datos de la empresa; no se conoce el ccodeps.",
            );
            return of(null);
          }),
        ),
      }).pipe(
        map(({ empresa }) => this.resolverEmpresa((empresa as any)?.data?.emp)),
        catchError(() => of(configSinCapas("", "", ""))),
        tap((config) => {
          this.actual = config;
          // Las utilidades puras de `shared/mapa/geo.utils` leen la proyección de aquí.
          setProyeccionMapa(config.proyecciones.mapa);
        }),
        shareReplay({ bufferSize: 1, refCount: false }),
      );
    }
    return this.peticion$;
  }

  private resolverEmpresa(emp: any): GisEpsConfig {
    const lon = Number(emp?.longitud);
    const lat = Number(emp?.latitud);
    this.centroEmpresa =
      Number.isFinite(lon) && Number.isFinite(lat) && !(lon === 0 && lat === 0)
        ? [lon, lat]
        : undefined;

    const ccodeps: string | undefined = emp?.ccodeps
      ? String(emp.ccodeps).trim()
      : undefined;
    const config = ccodeps ? CONFIG_EPS[ccodeps] : undefined;

    if (config) return config;

    // Sin entrada en CONFIG_EPS no se pueden deducir los nombres de capa: catálogo vacío.

    console.warn(
      `[GIS] La EPS "${ccodeps ?? "(sin ccodeps)"}" no tiene entrada en CONFIG_EPS; ` +
        `se omiten las capas WMS (los nombres de capa no se pueden deducir). ` +
        `Agregue su ccodeps en core/gis/eps-config.data.ts con las capas que publica.`,
    );

    return configSinCapas(ccodeps ?? "", emp?.URLGIS, emp?.WORKSPACE);
  }

  /** `URLGIS` llega como host raíz; el endpoint de GeoServer le agrega `/geoserver`. */

  get config(): GisEpsConfig {
    return this.actual;
  }

  get proyeccionMapa(): string {
    return this.actual.proyecciones.mapa;
  }

  /** Zona UTM de la EPS (varía con la región, no es siempre 18S). */
  get proyeccionUtm(): string {
    return this.actual.proyecciones.utm;
  }

  get vista(): GisVistaConfig {
    const otraCiudad = this.otraCiudadActiva;
    if (otraCiudad) return otraCiudad.vista;
    if (this.actual.vista) return this.actual.vista;
    if (this.centroEmpresa) {
      return { centro: this.centroEmpresa, zoom: ZOOM_POR_DEFECTO };
    }
    return VISTA_POR_DEFECTO;
  }

  get ortofotos(): OrtofotoGis[] {
    return (this.otraCiudadActiva ?? this.actual).ortofotos ?? [];
  }

  /** Título de la EPS, o el de la otra ciudad si se entró por su sistema. */
  get descripcion(): string {
    return this.otraCiudadActiva?.descripcion ?? this.actual.descripcion;
  }

  get otrasCiudades(): CiudadGis[] {
    return this.actual.otrasCiudades ?? [];
  }

  /** Otra ciudad elegida al entrar (por el nombre del sistema de la tarjeta); null si se trabaja en la principal. */
  get otraCiudadActiva(): CiudadGis | null {
    const sistema = (sessionStorage.getItem("sistemaElegido") ?? "").trim().toUpperCase();
    if (!sistema) return null;
    return this.otrasCiudades.find((ciudad) => ciudad.sistema === sistema) ?? null;
  }

  /** Símbolo que declara la EPS para una capa en el panel; sin él, el panel usa el de siempre para ese rol. */
  simboloCapa(rol: CapaGisId): SimboloCapaGis | undefined {
    return this.actual.simbolosCapas?.[rol];
  }

  urlWms(): string {
    const { baseUrl, workspace } = this.actual.geoserver;
    return `${baseUrl}/${workspace}/wms`;
  }

  urlWfs(): string {
    const { baseUrl, workspace } = this.actual.geoserver;
    return `${baseUrl}/${workspace}/ows`;
  }

  urlGetFeature(
    id: CapaGisId,
    cqlFilter?: string,
    parametrosExtra: Record<string, string> = {},
  ): string | null {
    const typeName = this.capa(id);
    if (!typeName) return null;

    const params = new URLSearchParams({
      service: "WFS",
      version: "1.0.0",
      request: "GetFeature",
      typeName,
      outputFormat: "application/json",
      ...parametrosExtra,
    });
    // GeoServer no acepta bbox y CQL_FILTER juntos: una búsqueda con bbox ya mira alrededor de un punto del mapa.
    const filtro = "bbox" in parametrosExtra ? cqlFilter : this.conZonaTrabajo(cqlFilter);
    if (filtro) params.set("CQL_FILTER", filtro);

    return `${this.urlWfs()}?${params.toString()}`;
  }

  private conZonaTrabajo(cqlFilter?: string): string | undefined {
    const zona = this.otraCiudadActiva?.zonaTrabajo ?? this.actual.zonaTrabajo;
    if (!zona) return cqlFilter;
    const filtroZona = `BBOX(${zona.campoGeometria},${zona.extensionUtm.join(",")},'${this.proyeccionUtm}')`;
    return cqlFilter ? `(${cqlFilter}) AND ${filtroZona}` : filtroZona;
  }

  /** Las de la EPS más las propias de la otra ciudad con que se entró (por ejemplo, la red de agua de Requena). */
  get capasTecnicasDeclaradas(): CapasTecnicasGis {
    return { ...(this.actual.capasTecnicas ?? {}), ...(this.otraCiudadActiva?.capasTecnicas ?? {}) };
  }

  private nombreDeclarado(id: CapaGisId): string | undefined {
    return this.actual.capas[id] ?? this.capasTecnicasDeclaradas[id];
  }

  sldCapa(id: CapaGisId): string | undefined {
    const estilo = this.actual.estilosCapas?.[id];
    const nombre = this.nombreDeclarado(id);
    if (!estilo || !nombre) return undefined;
    return crearSld(nombre.slice(nombre.indexOf(":") + 1), estilo);
  }

  tieneCapa(id: CapaGisId): boolean {
    return !!this.nombreDeclarado(id);
  }

  capa(id: CapaGisId): string {
    return this.calificar(this.nombreDeclarado(id));
  }

  lotesPorSector(sufijo: string): string {
    const plantilla = this.actual.capas.lotesPorSector;
    if (!plantilla) return this.capa("lotes");
    return this.calificar(plantilla.replace("{sector}", sufijo));
  }

  // Excluye las plantillas con `{sector}` y los roles de `excluir`.
  capasParaUi(excluir: CapaGisId[] = []): CapaGisUi[] {
    return this.aUi(this.actual.capas, excluir);
  }

  capasTecnicasParaUi(excluir: CapaGisId[] = []): CapaGisUi[] {
    return this.aUi(this.capasTecnicasDeclaradas, excluir);
  }

  private aUi(
    catalogo: Record<string, string | undefined>,
    excluir: CapaGisId[],
  ): CapaGisUi[] {
    const omitidos = new Set<string>(excluir);
    return Object.entries(catalogo)
      .filter(
        ([rol, nombre]) =>
          !!nombre && !nombre.includes("{") && !omitidos.has(rol),
      )
      .map(([rol]) => ({
        id: rol,
        label: this.etiquetaCapa(rol),
        capa: this.capa(rol),
      }));
  }

  private static readonly ROL_POR_SWITCH: Record<string, CapaGisId> = {
    lotes: "lotes",
    sectores: "sectoresComerciales",
    calles: "calles",
    manzanas: "manzanas",
    rutaLectura: "rutaLectura",
    centroideFicha: "centroideFicha",
  };

  // Los switches vectoriales (sin rol WMS) dibujan clientes: se conservan salvo que la EPS no los tenga.
  soloCapasPublicadas<T extends { id: string }>(switches: T[]): T[] {
    return switches.filter((s) => {
      const rol = GisConfigService.ROL_POR_SWITCH[s.id];
      return rol ? this.tieneCapa(rol) : !this.actual.sinCapasDeClientes;
    });
  }

  etiquetaCapa(id: CapaGisId): string {
    const declarada = this.actual.etiquetas?.[id] ?? ETIQUETAS_POR_DEFECTO[id];
    if (declarada) return declarada;
    const palabras = String(id)
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      .replace(/[_-]+/g, " ")
      .trim();
    return palabras.charAt(0).toUpperCase() + palabras.slice(1);
  }

  get usuariosDesdeFichasGeoserver(): boolean {
    return !!this.actual.usuariosDesdeFichasGeoserver && this.tieneCapa("centroideFicha");
  }

  consultaCapa(id: CapaGisId): ConsultaCapaGis {
    return this.actual.consultaCapas?.[id] ?? {};
  }

  /** Si las fichas catastrales de la EPS traen fotos (fachada, medidor): sin ellas la ficha impresa va sin fotos. */
  get tieneFotosDeFicha(): boolean {
    return Object.values(this.actual.consultaCapas ?? {}).some((consulta) => Object.keys(consulta.fotos ?? {}).length > 0);
  }

  filtrosCapa(id: CapaGisId): FiltroCapaGis[] {
    return this.actual.filtrosCapas?.[id] ?? [];
  }

  calificarCapa(nombre: string | undefined): string {
    return this.calificar(nombre);
  }

  private calificar(nombre: string | undefined): string {
    if (!nombre) return "";
    if (nombre.includes(":")) return nombre;
    return `${this.actual.geoserver.workspace}:${nombre}`;
  }
}
