/**
 * Las capas reservan abajo el alto de la leyenda. Con el alto real (no un tope fijo) no queda hueco entre los dos
 * paneles cuando la leyenda es más baja, y no se montan cuando crece. Lo usa el mixin leyenda-oscura.
 */
export class AltoDeLeyenda {
  private observador?: ResizeObserver;
  private contenedor?: HTMLElement;

  seguir(panel?: HTMLElement): void {
    this.observador?.disconnect();
    this.contenedor?.style.removeProperty("--alto-leyenda-medido");
    this.contenedor = panel?.closest<HTMLElement>(".cd-wrapper") ?? undefined;
    const contenedor = this.contenedor;
    if (!panel || !contenedor) return;
    this.observador = new ResizeObserver(() =>
      contenedor.style.setProperty("--alto-leyenda-medido", `${Math.ceil(panel.getBoundingClientRect().height)}px`),
    );
    this.observador.observe(panel);
  }

  detener(): void {
    this.seguir(undefined);
  }
}
