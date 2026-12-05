import { Injectable, inject } from "@angular/core";
import { HttpClient } from "@angular/common/http";
import { Observable, map, of } from "rxjs";
import { environment } from "projects/environments/environment";
import { SucursalesService } from "@host/_servicios/seguridad/sucursales.service";
import { SectoresCicloService } from "@host/_servicios/seguridad/sectores-ciclo.service";
import { Sucursales } from "@host/_models/administracion/sucursales";
import { SedeOperacionalService } from "@host/_servicios/seguridad/sede-operacional.service";
import { SedeOperacional } from "@host/_models/administracion/sede_operacional";

import { GisConfigService } from "./gis-config.service";

// Listas del backend de Vektors que leen la base comercial del sistema elegido (la API externa siempre lee la principal).
const URL_LISTAS_CIUDAD = `${environment.HOST_API_vektors_georeferencia}vektors-listas/`;

/**
 * Sucursales de las pantallas de Vektors. En otra ciudad (entrando por VEKTORS REQUENA) el servicio de seguridad y la
 * API externa devuelven las de la ciudad principal: aquí salen de la base de esa ciudad. En la principal no cambia nada.
 */
@Injectable()
export class SucursalesDeLaCiudadService extends SucursalesService {
  private readonly gis = inject(GisConfigService);
  private readonly cliente = inject(HttpClient);

  override obtener_x_estareg(): Observable<Sucursales[]> {
    const otraCiudad = this.gis.otraCiudadActiva;
    if (!otraCiudad) return super.obtener_x_estareg();
    const sucursal = new Sucursales();
    sucursal.codemp = sessionStorage.getItem("codemp") ?? undefined;
    sucursal.codsuc = otraCiudad.sucursal.codsuc;
    sucursal.nombre = otraCiudad.sucursal.nombre;
    return of([sucursal]);
  }

  override drop_sucursales_x_ciclo(codciclo) {
    if (!this.gis.otraCiudadActiva) return super.drop_sucursales_x_ciclo(codciclo);
    return this.cliente
      .get<{ data?: Sucursales[] }>(`${URL_LISTAS_CIUDAD}sucursales-x-ciclo/${codciclo}`)
      .pipe(map((respuesta) => respuesta?.data ?? []));
  }
}

/** Sedes de las pantallas de Vektors: en otra ciudad, solo la sede de esa ciudad (con ella se piden sus CAR). */
@Injectable()
export class SedesDeLaCiudadService extends SedeOperacionalService {
  private readonly gis = inject(GisConfigService);

  override obtener_x_estareg() {
    const otraCiudad = this.gis.otraCiudadActiva;
    if (!otraCiudad) return super.obtener_x_estareg();
    const sede = new SedeOperacional();
    sede.codemp = sessionStorage.getItem("codemp") ?? "";
    sede.codsede = otraCiudad.sede.codsede;
    sede.nombre = otraCiudad.sede.nombre;
    return of([sede]);
  }
}

/** Sectores por ciclo de las pantallas de Vektors, de la base de la ciudad con que se entró. */
@Injectable()
export class SectoresDeLaCiudadService extends SectoresCicloService {
  private readonly gis = inject(GisConfigService);
  private readonly cliente = inject(HttpClient);

  override drop_sectores_x_ciclo(codciclo, codsuc) {
    if (!this.gis.otraCiudadActiva) return super.drop_sectores_x_ciclo(codciclo, codsuc);
    // Mismo orden de la ruta que la API externa, para que el procedimiento reciba lo mismo.
    return this.cliente
      .get<{ data?: unknown[] }>(`${URL_LISTAS_CIUDAD}sectores-x-ciclo/${codciclo}/${codsuc}`)
      .pipe(map((respuesta) => respuesta?.data ?? []));
  }
}
