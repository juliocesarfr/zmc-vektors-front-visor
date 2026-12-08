import { HttpClient } from "@angular/common/http";
import { Injectable, inject } from "@angular/core";
import { Observable, throwError } from "rxjs";
import { catchError, map, timeout } from "rxjs/operators";
import { CatastroService } from "@host/_servicios/vektors/catastro.service";
import { Response_Generico } from "@host/_reponse/response_generico";
import { BuscarClientesRadioRequest, ClienteRadioResponse } from "./clientes-radio.model";

@Injectable({
  providedIn: "root",
})
export class ClientesRadioService {
  private readonly http = inject(HttpClient);
  private readonly catastroService = inject(CatastroService);

  buscarClientesPorRadio(
    filtro: BuscarClientesRadioRequest
  ): Observable<ClienteRadioResponse[]> {
    const url = `${this.catastroService.urlAdministracion}clientes/por-radio`;
    return this.http
      .post<Response_Generico<ClienteRadioResponse[]>>(url, filtro)
      .pipe(
        timeout(10000),
        map((res) => {
          if (!res?.success) throw new Error(res?.mensaje);
          return res.data || [];
        }),
        catchError((err) => {
          console.warn("[CLIENTES-RADIO] Error al consultar clientes por radio desde backend:", err);
          // Sin los clientes de la zona todos los comercios saldrían como "sin cliente": es preferible avisar.
          return throwError(() => new Error("No se pudieron consultar los clientes de la zona. Esta EPS aún no tiene habilitada la detección de comercios."));
        })
      );
  }
}

