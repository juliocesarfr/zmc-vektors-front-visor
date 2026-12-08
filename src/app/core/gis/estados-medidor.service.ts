import { Injectable, inject } from "@angular/core";
import { HttpClient } from "@angular/common/http";
import { Observable, catchError, map, of } from "rxjs";
import { environment } from "projects/environments/environment";
import { EstadoMedidor } from "@host/_models/vektors/EstadoMedidor";

// Lecturas con el estado vacío o con un código que no está en el catálogo: con ella las opciones suman el total.
const SIN_ESTADO: EstadoMedidor = { codigo: "SIN", descripcion: "SIN ESTADO", activo: 1 };

/** Estados del medidor para los filtros de micromedición, de la base de la ciudad con que se entró. */
@Injectable({ providedIn: "root" })
export class EstadosMedidorService {
  private readonly cliente = inject(HttpClient);

  /** Lista vacía si la EPS todavía no tiene el procedimiento: el filtro sale sin opciones y no filtra. */
  listar(): Observable<EstadoMedidor[]> {
    return this.cliente
      .get<{ data?: EstadoMedidor[] }>(`${environment.HOST_API_vektors_georeferencia}vektors-listas/estados-medidor`)
      .pipe(
        map((respuesta) => (respuesta?.data?.length ? [...respuesta.data.map(conNombre), SIN_ESTADO] : [])),
        catchError(() => of([])),
      );
  }
}

function conNombre(estado: EstadoMedidor): EstadoMedidor {
  const descripcion = (estado.descripcion ?? "").trim();
  return { ...estado, descripcion: Number(estado.activo) === 1 ? descripcion : `${descripcion} (inactivo)` };
}
