import { NgModule } from "@angular/core";
import { RouterModule, Routes } from "@angular/router";

import { conConfigGis } from "../core/gis";
import { MODO_CORTE, MODO_REAPERTURA } from "../_pages/cobranza/seguimiento-programa/modos-seguimiento";

const routes: Routes = conConfigGis([
  {
    path: "main",
    data: { preload: true },
    loadChildren: () =>
      import("../_pages/main-georeferencia/main-georeferencia.module").then(
        (m) => m.MainGeoreferenciaModule,
      ),
  },
 
  {
    path: "micromedicion/control-digitacion",
    loadComponent: () =>
      import("../_pages/micromedicion/controldigitacion/controldigitacion.component").then(
        (m) => m.ControldigitacionComponent,
      ),
  },
  {
    path: "micromedicion/seguimiento_de_lectura_x_inspector",
    loadComponent: () =>
      import("../_pages/micromedicion/seguimiento-de-lectura-xinspector/seguimiento-de-lectura-xinspector.component").then(
        (m) => m.SeguimientoDeLecturaXinspectorComponent,
      ),
  },
  {
    path: "micromedicion/variacion_x_consumo",
    loadComponent: () =>
      import("../_pages/micromedicion/variacion-x-consumo/variacion-x-consumo.component").then(
        (m) => m.VariacionXConsumoComponent,
      ),
  },
  {
    path: "micromedicion/variacion_x_promedio",
    loadComponent: () =>
      import("../_pages/micromedicion/variacion-x-promedio/variacion-x-promedio.component").then(
        (m) => m.VariacionXPromedioComponent,
      ),
  },
  {
    path: "cobranza/seguimiento_cortes_conprograma",
    loadComponent: () =>
      import("../_pages/cobranza/seguimiento-programa/seguimiento-programa.component").then(
        (m) => m.SeguimientoProgramaComponent,
      ),
    data: { modo: MODO_CORTE },
  },
  {
    path: "cobranza/seguimiento_reapertura_conprograma",
    loadComponent: () =>
      import("../_pages/cobranza/seguimiento-programa/seguimiento-programa.component").then(
        (m) => m.SeguimientoProgramaComponent,
      ),
    data: { modo: MODO_REAPERTURA },
  },
  {
    path: "catastro/conexiones_nuevas",
    loadComponent: () =>
      import("../_pages/catastro/conexiones-nuevas/conexiones-nuevas.component").then(
        (m) => m.ConexionesNuevasComponent,
      ),
  },
  {
    path: "catastro/modificaciones_catastrales",
    loadComponent: () =>
      import("../_pages/catastro/modificaciones-catastrales/modificaciones-catastrales.component").then(
        (m) => m.ModificacionesCatastralesComponent,
      ),
  },
  {
    path: "catastro/padron_de_clientes",
    loadComponent: () =>
      import("../_pages/catastro/padron-de-clientes/padron-de-clientes.component").then(
        (m) => m.PadronDeClientesComponent,
      ),
  },
  {
    path: "catastro/avance_catastro",
    loadComponent: () =>
      import("../_pages/catastro/avance-catastro/avance-catastro.component").then(
        (m) => m.AvanceCatastroComponent,
      ),
  },
  {
    path: "reclamos/problemas_operacionales",
    loadComponent: () =>
      import("../_pages/reclamos/problemas-operacionales/problemas-operacionales.component").then(
        (m) => m.ProblemasOperacionalesComponent,
      ),
  },
  {
    path: "distribucion/horario_abastecimiento",
    loadComponent: () =>
      import("../_pages/distribucion/horario-abastecimiento/horario-abastecimiento.component").then(
        (m) => m.HorarioAbastecimientoComponent,
      ),
  },
  {
    path: "comercializacion/consultas",
    loadComponent: () =>
      import("../_pages/comercializacion/consultas/consultas.component").then(
        (m) => m.ConsultasComponent,
      ),
  },
  {
    path: "recaudacion/cobertura_x_car",
    loadComponent: () =>
      import("../_pages/recaudacion/cobertura-x-car/cobertura-x-car.component").then(
        (m) => m.CoberturaXCarComponent,
      ),
  },
  {
    path: "vma/padron_de_clientes",
    loadComponent: () =>
      import("../_pages/vma/padron-clientes-vma/padron-clientes-vma.component").then(
        (m) => m.PadronClientesVmaComponent,
      ),
  },
  {
    path: "facturacion/clientes_vma",
    loadComponent: () =>
      import("../_pages/facturacion/facturacion-clientes-vma/facturacion-clientes-vma.component").then(
        (m) => m.FacturacionClientesVmaComponent,
      ),
  },
  {
    path: "facturacion/clientes_altos_consumidores",
    loadComponent: () =>
      import("../_pages/facturacion/facturacion-clientes-altos-consumidores/facturacion-clientes-altos-consumidores.component").then(
        (m) => m.FacturacionClientesAltosConsumidoresComponent,
      ),
  },
  {
    path: "facturacion/clientes_seguimiento_comercial",
    loadComponent: () =>
      import("../_pages/facturacion/facturacion-clientes-seguimiento-comercial/facturacion-clientes-seguimiento-comercial.component").then(
        (m) => m.FacturacionClientesSeguimientoComercialComponent,
      ),
  },
  {
    path: "reclamos/primera_instancia",
    loadComponent: () =>
      import("../_pages/reclamos/reclamos-primera-instancia/reclamos-primera-instancia.component").then(
        (m) => m.ReclamosPrimeraInstanciaComponent,
      ),
  },
  {
    path: "reclamos/fundados_infundados",
    loadComponent: () =>
      import("../_pages/reclamos/reclamos-fundados-infundados/reclamos-fundados-infundados.component").then(
        (m) => m.ReclamosFundadosInfundadosComponent,
      ),
  },
  { path: "", redirectTo: "main", pathMatch: "full" },
]);

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule],
})
export class PagesGeoreferenciaRoutingModule {}
