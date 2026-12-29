"""Convierte un modelo IFC para el visor del CDE (ADR 0014).

Uso:  python ifc_convert.py <modelo.ifc> <salida.glb> <salida.json>

- salida.glb: malla 3D (glTF binario, eje Y arriba, metros). Cada nodo se llama con el GUID
  del elemento IFC, así el visor encuentra sus datos.
- salida.json: niveles y datos de cada elemento (nombre, tipo, nivel y propiedades simples).

La última línea de stdout es un JSON con el resumen (lo guarda la API como `meta`).
No usa red ni escribe fuera de las rutas indicadas.
"""
import json
import multiprocessing
import sys
import time

import ifcopenshell
import ifcopenshell.geom as geom
import ifcopenshell.util.element as element_util
import ifcopenshell.util.unit as unit_util

MAX_PROPS = 40  # propiedades por elemento
MAX_TEXT = 120  # caracteres por valor


def simple(value):
    """Solo valores simples, cortos: el visor los muestra tal cual."""
    if isinstance(value, bool) or value is None:
        return value
    if isinstance(value, (int, float)):
        return round(value, 4) if isinstance(value, float) else value
    text = str(value)
    return text[:MAX_TEXT]


def storey_of(product):
    container = element_util.get_container(product)
    while container is not None and not container.is_a("IfcBuildingStorey"):
        container = element_util.get_container(container) if container.is_a("IfcProduct") else None
    return container


def properties(product):
    out = {}
    try:
        psets = element_util.get_psets(product)
    except Exception:  # propiedades mal formadas: el elemento se muestra sin ellas
        return out
    count = 0
    for pset_name, values in psets.items():
        clean = {}
        for key, value in values.items():
            if key == "id" or isinstance(value, (dict, list, tuple)):
                continue
            clean[key] = simple(value)
            count += 1
            if count >= MAX_PROPS:
                break
        if clean:
            out[pset_name] = clean
        if count >= MAX_PROPS:
            break
    return out


def export_data(model):
    # Elevaciones en metros, como la malla (el proyecto puede estar en mm).
    scale = unit_util.calculate_unit_scale(model)
    storeys = []
    for storey in model.by_type("IfcBuildingStorey"):
        elevation = getattr(storey, "Elevation", None)
        storeys.append(
            {
                "guid": storey.GlobalId,
                "name": simple(storey.Name or storey.LongName or "Nivel"),
                "elevation": round(elevation * scale, 3) if elevation is not None else None,
            }
        )
    storeys.sort(key=lambda s: (s["elevation"] is None, s["elevation"] or 0))
    elements = {}
    counts = {}
    for product in model.by_type("IfcProduct"):
        if product.is_a("IfcOpeningElement") or product.is_a("IfcSpatialStructureElement"):
            continue
        if not getattr(product, "Representation", None):
            continue
        storey = storey_of(product)
        kind = product.is_a()
        counts[kind] = counts.get(kind, 0) + 1
        elements[product.GlobalId] = {
            "n": simple(product.Name or ""),
            "t": kind,
            "s": storey.GlobalId if storey else None,
            "p": properties(product),
        }
    return storeys, elements, counts


def export_glb(model, output):
    settings = geom.settings()
    settings.set("use-world-coords", True)
    settings.set("weld-vertices", True)
    settings.set("apply-default-materials", True)
    serializer_settings = geom.serializer_settings()
    serializer_settings.set("use-element-guids", True)
    serializer_settings.set("y-up", True)
    serializer = geom.serializers.gltf(output, settings, serializer_settings)
    iterator = geom.iterator(settings, model, max(1, min(multiprocessing.cpu_count(), 8)))
    if not iterator.initialize():
        raise RuntimeError("El modelo no tiene geometría que convertir")
    serializer.setFile(model)
    serializer.setUnitNameAndMagnitude(iterator.unit_name(), iterator.unit_magnitude())
    serializer.writeHeader()
    shapes = 0
    while True:
        serializer.write(iterator.get())
        shapes += 1
        if not iterator.next():
            break
    serializer.finalize()
    return shapes


def main(argv):
    if len(argv) != 4:
        print(__doc__, file=sys.stderr)
        return 2
    source, glb, data = argv[1], argv[2], argv[3]
    started = time.time()
    model = ifcopenshell.open(source)
    storeys, elements, counts = export_data(model)
    with open(data, "w", encoding="utf-8") as handle:
        json.dump(
            {"schema": model.schema, "storeys": storeys, "elements": elements},
            handle,
            ensure_ascii=False,
            separators=(",", ":"),
        )
    shapes = export_glb(model, glb)
    top = sorted(counts.items(), key=lambda item: -item[1])[:12]
    summary = {
        "schema": model.schema,
        "storeys": len(storeys),
        "elements": len(elements),
        "shapes": shapes,
        "types": dict(top),
        "seconds": round(time.time() - started, 1),
        "converter": f"IfcOpenShell {ifcopenshell.version}",
    }
    print(json.dumps(summary, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
