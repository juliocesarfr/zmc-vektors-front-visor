import { Injectable, inject } from "@angular/core";
import { HttpClient } from "@angular/common/http";
import { Observable, catchError, map, of } from "rxjs";
import { environment } from "projects/environments/environment";

/** Reservorio o distrito que se puede elegir en los filtros de clientes. */
export interface ZonaDeClientes {
  codsuc: string;
  codigo: string;
  descripcion: string;
}

/**
 * Reservorios y distritos de la base comercial con que se entró. Lista vacía si la EPS todavía no tiene los
 * procedimientos: la pantalla no muestra el filtro.
 */
@Injectable({ providedIn: "root" })
export class ZonasDeClientesService {
  private readonly cliente = inject(HttpClient);

  reservorios(): Observable<ZonaDeClientes[]> {
    return this.listar("reservorios");
  }

  distritos(): Observable<ZonaDeClientes[]> {
    return this.listar("distritos-de-clientes");
  }

  private listar(lista: string): Observable<ZonaDeClientes[]> {
    return this.cliente
      .get<{ data?: ZonaDeClientes[] }>(`${environment.HOST_API_vektors_georeferencia}vektors-listas/${lista}`)
      .pipe(
        map((respuesta) => respuesta?.data ?? []),
        catchError(() => of([])),
      );
  }
}
