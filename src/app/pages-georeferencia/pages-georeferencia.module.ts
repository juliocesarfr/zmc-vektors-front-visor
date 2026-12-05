import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { SucursalesService } from '@host/_servicios/seguridad/sucursales.service';
import { SectoresCicloService } from '@host/_servicios/seguridad/sectores-ciclo.service';
import { SedeOperacionalService } from '@host/_servicios/seguridad/sede-operacional.service';

import { PagesGeoreferenciaRoutingModule } from './pages-georeferencia-routing.module';
import { SectoresDeLaCiudadService, SedesDeLaCiudadService, SucursalesDeLaCiudadService } from '../core/gis/sucursales-de-la-ciudad.service';

@NgModule({
  declarations: [],
  imports: [
    CommonModule,
    PagesGeoreferenciaRoutingModule
  ],
  // Las pantallas de Vektors usan las sucursales y sectores de la ciudad con que se entró (Requena tiene su propia base).
  providers: [
    { provide: SucursalesService, useClass: SucursalesDeLaCiudadService },
    { provide: SectoresCicloService, useClass: SectoresDeLaCiudadService },
    { provide: SedeOperacionalService, useClass: SedesDeLaCiudadService },
  ],
})
export class PagesGeoreferenciaModule { }
