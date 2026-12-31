import { HttpBackend, HttpClient, HttpErrorResponse } from "@angular/common/http";
import { Injectable, inject } from "@angular/core";
import { Observable, TimeoutError, throwError } from "rxjs";
import { catchError, map, switchMap, timeout } from "rxjs/operators";
import { CatastroService } from "@host/_servicios/vektors/catastro.service";
import { Response_Generico } from "@host/_reponse/response_generico";

import { distanciaHaversineMetros } from "../../shared/mapa/geo.utils";
import { BuscarClientesRadioRequest, ClienteRadioResponse } from "./clientes-radio.model";
import { DescripcionGeoServer, TIPOS_GEOMETRIA } from "./descarga-shape-gis.service";
import { CapaClientesGis } from "./gis-config.model";
import { GisConfigService } from "./gis-config.service";
import { WGS84 } from "./gis-proyeccion";

interface ElementoClienteGeoServer {
  geometry?: { coordinates?: unknown[] };
  properties?: Record<string, unknown>;
}

const MS_ESPERA_CLIENTES = 15000;
// El radio máximo es de 300 m: este tope no se alcanza ni en las zonas más densas.
const MAXIMO_CLIENTES_EN_RADIO = 5000;
const METROS_POR_GRADO_LATITUD = 111132;
const METROS_POR_GRADO_LONGITUD = 111320;

@Injectable({
  providedIn: "root",
})
export class ClientesRadioService {
  private readonly http = inject(HttpClient);
  private readonly catastroService = inject(CatastroService);
  private readonly gis = inject(GisConfigService);

  // Sin interceptores, por lo mismo que en ConsultaCapasGisService.
  private readonly httpGeoServer = new HttpClient(inject(HttpBackend));

  /** Clientes dentro del radio: de la capa de usuarios de GeoServer o, si la EPS no la declara, del backend. */
  buscarClientesPorRadio(
    filtro: BuscarClientesRadioRequest
  ): Observable<ClienteRadioResponse[]> {
    const capaClientes = this.gis.config.capaClientes;
    return capaClientes && this.gis.tieneCapa("usuarios")
      ? this.buscarEnGeoServer(filtro, capaClientes)
      : this.buscarEnBackend(filtro);
  }

  private buscarEnBackend(filtro: BuscarClientesRadioRequest): Observable<ClienteRadioResponse[]> {
    const url = `${this.catastroService.urlAdministracion}clientes/por-radio`;
    return this.http
      .post<Response_Generico<ClienteRadioResponse[]>>(url, filtro)
      .pipe(
        timeout(MS_ESPERA_CLIENTES),
        map((res) => {
          if (!res?.success) throw new Error(res?.mensaje);
          return res.data || [];
        }),
        catchError((error) => this.fallar("El sistema comercial", error))
      );
  }

  private buscarEnGeoServer(
    filtro: BuscarClientesRadioRequest,
    capaClientes: CapaClientesGis
  ): Observable<ClienteRadioResponse[]> {
    const capa = this.gis.capa("usuarios");
    const radioMetros = filtro.radioMetros ?? 100;
    const margenLatitud = radioMetros / METROS_POR_GRADO_LATITUD;
    const margenLongitud = radioMetros / (METROS_POR_GRADO_LONGITUD * Math.cos((filtro.lat * Math.PI) / 180));
    const recuadro = [
      filtro.lon - margenLongitud,
      filtro.lat - margenLatitud,
      filtro.lon + margenLongitud,
      filtro.lat + margenLatitud,
      WGS84,
    ].join(",");

    return this.columnasDeClientes(capa, capaClientes).pipe(
      switchMap((columnas) => {
        // Con `bbox` y no con DWITHIN: no depende del nombre de la geometría ni de las unidades de cada capa.
        const url = this.gis.urlGetFeature("usuarios", undefined, {
          propertyName: columnas.join(","),
          srsName: WGS84,
          bbox: recuadro,
          maxFeatures: String(MAXIMO_CLIENTES_EN_RADIO),
        })!;
        return this.pedirAGeoServer<{ features?: ElementoClienteGeoServer[] }>(url);
      }),
      map((respuesta) => this.aClientes(respuesta.features ?? [], capaClientes, filtro, radioMetros)),
      timeout(MS_ESPERA_CLIENTES),
      catchError((error) => this.fallar(`GeoServer (capa ${capa})`, error))
    );
  }

  // Se piden solo estas columnas porque las fichas de algunas EPS traen DNI, teléfono y correo del titular.
  private columnasDeClientes(capa: string, capaClientes: CapaClientesGis): Observable<string[]> {
    const parametros = new URLSearchParams({
      service: "WFS",
      version: "1.0.0",
      request: "DescribeFeatureType",
      typeName: capa,
      outputFormat: "application/json",
    });
    return this.pedirAGeoServer<DescripcionGeoServer>(`${this.gis.urlWfs()}?${parametros}`).pipe(
      map((descripcion) => {
        const propiedades = descripcion.featureTypes?.[0]?.properties ?? [];
        const geometrias = propiedades.filter((propiedad) => TIPOS_GEOMETRIA.has(propiedad.localType));
        const geometria = geometrias.find((propiedad) => propiedad.localType !== "Geometry") ?? geometrias[0];
        if (!geometria) throw new Error("la capa no tiene geometría publicada.");

        const publicadas = new Set(propiedades.map((propiedad) => propiedad.name));
        if (!publicadas.has(capaClientes.campoCliente)) {
          throw new Error(`la capa no publica la columna del código de cliente (${capaClientes.campoCliente}).`);
        }
        const opcionales = [
          capaClientes.campoCategoria,
          capaClientes.campoFecha,
          capaClientes.campoHora,
          ...(capaClientes.camposDireccion ?? []),
        ].filter((columna): columna is string => !!columna && publicadas.has(columna));
        return [geometria.name, capaClientes.campoCliente, ...opcionales];
      })
    );
  }

  // Como texto porque GeoServer responde sus errores con estado 200 y un XML.
  private pedirAGeoServer<Respuesta>(url: string): Observable<Respuesta> {
    return this.httpGeoServer.get(url, { responseType: "text" }).pipe(
      map((texto) => {
        if (texto.trimStart().startsWith("{")) return JSON.parse(texto) as Respuesta;
        const detalle = texto.match(/<ServiceException(?:\s[^>]*)?>([\s\S]*?)<\/ServiceException>/)?.[1]?.trim();
        throw new Error(detalle || "devolvió una respuesta que no se puede leer.");
      })
    );
  }

  private aClientes(
    elementos: ElementoClienteGeoServer[],
    capaClientes: CapaClientesGis,
    filtro: BuscarClientesRadioRequest,
    radioMetros: number
  ): ClienteRadioResponse[] {
    const { campoCliente, campoCategoria, campoFecha, campoHora, camposDireccion } = capaClientes;
    const texto = (valor: unknown): string => String(valor ?? "").trim();
    const momento = (elemento: ElementoClienteGeoServer): string =>
      [campoFecha, campoHora].map((campo) => (campo ? texto(elemento.properties?.[campo]) : "")).join(" ");
    elementos.sort((primero, segundo) => momento(segundo).localeCompare(momento(primero)));

    const clientes = new Map<number, ClienteRadioResponse>();
    for (const elemento of elementos) {
      const propiedades = elemento.properties ?? {};
      // Los códigos con letras ("S0115") no son clientes.
      const codigo = texto(propiedades[campoCliente]);
      const codcliente = /^\d+$/.test(codigo) ? Number(codigo) : 0;
      if (!codcliente || clientes.has(codcliente)) continue;

      // En un MultiPoint las coordenadas vienen un nivel más adentro.
      const [lon, lat] = (elemento.geometry?.coordinates?.flat() ?? []) as number[];
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;

      // Antes de dar al cliente por visto: el recuadro incluye esquinas que quedan fuera del círculo.
      const distanciaMetros = distanciaHaversineMetros(lon, lat, filtro.lon, filtro.lat);
      if (distanciaMetros > radioMetros) continue;

      clientes.set(codcliente, {
        codcliente,
        lon,
        lat,
        distanciaMetros,
        nomtar: campoCategoria ? texto(propiedades[campoCategoria]) : "",
        direccion: (camposDireccion ?? []).map((campo) => texto(propiedades[campo])).filter(Boolean).join(" "),
      });
    }

    return [...clientes.values()].sort((primero, segundo) => primero.distanciaMetros! - segundo.distanciaMetros!);
  }

  private fallar(origen: string, error: unknown): Observable<never> {
    console.warn(`[CLIENTES-RADIO] ${origen} no devolvió los clientes del radio:`, error);
    let causa: string;
    if (error instanceof TimeoutError) {
      causa = `no respondió en ${MS_ESPERA_CLIENTES / 1000} segundos.`;
    } else if (error instanceof HttpErrorResponse) {
      causa = error.status === 0 ? "no se pudo establecer la conexión." : `respondió con el error HTTP ${error.status}.`;
    } else {
      causa = (error as Error)?.message || "no indicó la causa.";
    }
    return throwError(() => new Error(`No se pudieron consultar los clientes de la zona. ${origen}: ${causa}`));
  }
}
