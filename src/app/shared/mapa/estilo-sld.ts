import type { EstiloCapaGis } from "../../core/gis/gis-config.model";

const parametro = (nombre: string, valor: string | number) => `<CssParameter name="${nombre}">${valor}</CssParameter>`;

function simbolo(estilo: EstiloCapaGis): string {
  if (estilo.forma === "area") {
    return (
      `<PolygonSymbolizer><Fill>${parametro("fill", estilo.color)}${parametro("fill-opacity", 0.12)}</Fill>` +
      `<Stroke>${parametro("stroke", estilo.color)}${parametro("stroke-width", 2)}</Stroke></PolygonSymbolizer>`
    );
  }
  return (
    `<PointSymbolizer><Graphic><Mark><WellKnownName>circle</WellKnownName>` +
    `<Fill>${parametro("fill", estilo.color)}</Fill>` +
    `<Stroke>${parametro("stroke", "#ffffff")}${parametro("stroke-width", 1.5)}</Stroke>` +
    `</Mark><Size>9</Size></Graphic></PointSymbolizer>`
  );
}

function rotulo(estilo: EstiloCapaGis): string {
  if (!estilo.campoEtiqueta) return "";
  if (estilo.forma === "punto") {
    return (
      `<TextSymbolizer><Label><ogc:PropertyName>${estilo.campoEtiqueta}</ogc:PropertyName></Label>` +
      `<Font>${parametro("font-family", "Arial")}${parametro("font-size", 11)}${parametro("font-weight", "bold")}</Font>` +
      `<LabelPlacement><PointPlacement>` +
      `<AnchorPoint><AnchorPointX>0.5</AnchorPointX><AnchorPointY>0.0</AnchorPointY></AnchorPoint>` +
      `<Displacement><DisplacementX>0</DisplacementX><DisplacementY>8</DisplacementY></Displacement>` +
      `</PointPlacement></LabelPlacement>` +
      `<Halo><Radius>2</Radius><Fill>${parametro("fill", "#ffffff")}</Fill></Halo>` +
      `<Fill>${parametro("fill", "#0f172a")}</Fill></TextSymbolizer>`
    );
  }
  return (
    `<TextSymbolizer><Label><ogc:PropertyName>${estilo.campoEtiqueta}</ogc:PropertyName></Label>` +
    `<Font>${parametro("font-family", "Arial")}${parametro("font-size", 12)}${parametro("font-weight", "bold")}</Font>` +
    `<Halo><Radius>2</Radius><Fill>${parametro("fill", "#ffffff")}</Fill></Halo>` +
    `<Fill>${parametro("fill", estilo.color)}</Fill></TextSymbolizer>`
  );
}

/**
 * SLD para mandar como SLD_BODY.
 * @param nombreCapa nombre SIN workspace: el servicio WMS del workspace ignora el estilo si lleva prefijo.
 */
export function crearSld(nombreCapa: string, estilo: EstiloCapaGis): string {
  const escala = estilo.escalaMaxima ? `<MaxScaleDenominator>${estilo.escalaMaxima}</MaxScaleDenominator>` : "";
  const reglas =
    estilo.forma === "punto" && estilo.campoEtiqueta
      ? `<Rule>${escala}${simbolo(estilo)}</Rule>` +
        `<Rule><MaxScaleDenominator>${Math.min(estilo.escalaMaxima ?? 2500, 2500)}</MaxScaleDenominator>${rotulo(estilo)}</Rule>`
      : `<Rule>${escala}${simbolo(estilo)}${rotulo(estilo)}</Rule>`;

  return (
    `<StyledLayerDescriptor version="1.0.0" xmlns="http://www.opengis.net/sld" xmlns:ogc="http://www.opengis.net/ogc">` +
    `<NamedLayer><Name>${nombreCapa}</Name><UserStyle><FeatureTypeStyle>` +
    reglas +
    `</FeatureTypeStyle></UserStyle></NamedLayer></StyledLayerDescriptor>`
  );
}
