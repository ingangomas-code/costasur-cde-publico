# ADR 0003 — Documentos en disco detrás de un adaptador de almacenamiento

- **Estado:** aceptada (Ola 1, noviembre de 2026)
- **Ámbito:** `api/src/storage/**`, `api/src/routes/documents.ts`

## Contexto

Un CDE (ISO 19650) vive de sus documentos: planos PDF, DWG/DXF, cartas, licencias. En el MVP la subida no era transaccional (podían quedar archivos huérfanos o filas sin archivo) y el versionado era incompleto. En local queremos disco; si Costasur lo adopta, lo natural será S3/MinIO o un NAS.

## Decisión

- Interfaz `StorageAdapter` (`put`, `stream` con rango, `stat`, `remove`, temporales). Hoy: implementación en disco bajo `CDE_STORAGE_DIR`.
- **Ruta derivada de ids**, nunca del nombre que envía el cliente: `<project>/<document>/<version>_<nombre-saneado>`. Una restricción `CHECK` en `document_versions` impide rutas con `..`.
- **Subida en una transacción:** recibir en `.tmp` → sha256, tamaño y tipo por _magic bytes_ (PDF, PNG, JPG, DOCX, DWG, DXF; la extensión debe coincidir) → comprobar visibilidad → mover → función SQL (`app.register_document`, `app.add_document_version`) → si algo falla, incluido el `COMMIT`, el archivo se borra.
- Versionado real: v1, v2…, versión vigente, sha256 como `ETag`, descargas con `Range`.
- Límite de tamaño `CDE_MAX_UPLOAD_MB` (50 MB) y límite de tasa propio para subidas (ADR 0007).

## Consecuencias

- Cambiar a S3/MinIO no toca rutas ni SQL: es otra implementación del adaptador.
- `storage/` no se versiona; `npm run db:reset` regenera los PDF demo y comprueba su sha256.
- Las copias de seguridad deben incluir **la base y `storage/` juntos** (Ola 4).

## Alternativas descartadas

- **Archivos como `bytea` en Postgres:** simple pero hincha la base y las copias; mal encaje con planos de decenas de MB.
- **Ruta con el nombre original:** riesgo de _path traversal_ y colisiones.
