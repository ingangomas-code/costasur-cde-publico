# Costasur CDE

Entorno Común de Datos (CDE, ISO 19650) para **Costasur Dominicana — Casa de Campo**: inventario permanente de activos, expedientes de obra, documentos versionados con visor PDF/DXF y anotaciones, revisiones por departamento, workflow con gates en la base de datos, inspecciones, bitácora, calendario, notificaciones y auditoría.

> Proyecto de Trabajo Fin de Máster (MINAEC) construido para ser usable en la práctica y escalable. Datos de demostración ficticios.

## Puesta en marcha

Requisitos: Docker Desktop, Node.js 20+ y npm. Guía paso a paso para Windows (< 15 min): [`docs/LOCAL_SETUP.md`](docs/LOCAL_SETUP.md).

```bash
cp .env.example .env
npm install
npm run db:up      # Postgres 17 en Docker (puerto 55432)
npm run db:reset   # esquema + datos demo + PDF demo
npm run dev:api    # API en http://localhost:4000
npm run dev:web    # Web en http://localhost:3000 (otra terminal)
```

Abre http://localhost:3000 y elige un perfil: cada uno tiene los permisos reales de su rol (modo persona, sin contraseña, solo local). Recorrido completo, perfil por perfil: [`docs/GUIA_PASEO_COMPLETO.md`](docs/GUIA_PASEO_COMPLETO.md).

## Calidad

```bash
npm run check      # lint + formato + tipos + pruebas (BD, API, web) + build con presupuesto de bundle
npm run test:e2e   # Playwright: flujo PRD §16 y matriz de personas en el navegador
npm run db:perf    # EXPLAIN ANALYZE de los listados con volumen sintético (antes/después de 0040)
```

La CI ejecuta lo mismo, más gitleaks, Semgrep y `npm audit`. Qué se verifica y cómo: [`docs/ENGINEERING.md`](docs/ENGINEERING.md) y [ADR 0006](docs/adr/0006-verificacion-por-herramientas.md).

## Arquitectura

| Carpeta   | Contenido                                                                                                                            |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `web/`    | React 19 + Vite + Tailwind 4 + React Router 7 + TanStack Query. Componentes en `web/src/ui`, gráficos ECharts en `web/src/ui/charts` |
| `api/`    | Fastify + zod + `pg` (sin ORM); una transacción por petición con la identidad fijada; helmet, límites de tasa                        |
| `db/`     | Migraciones SQL numeradas, seed demo, pruebas de permisos, gates e índices                                                           |
| `shared/` | Tipos y constantes del contrato compartidos por web y API                                                                            |
| `e2e/`    | Pruebas Playwright                                                                                                                   |
| `docs/`   | Contrato de API, ADR, instalación, guía visual, marca                                                                                |

- **Autorización en Postgres:** RLS en todas las tablas y funciones `app.*` con los gates del workflow ([ADR 0001](docs/adr/0001-postgres-rls-gates-en-bd.md)).
- **Identidad y almacenamiento detrás de adaptadores** ([ADR 0002](docs/adr/0002-modo-persona-adaptador-identidad.md), [ADR 0003](docs/adr/0003-adaptador-almacenamiento.md)).
- **Seguridad de la API:** CSP única para web y API, límites de tasa, `x-request-id`, logs sin datos personales ([ADR 0007](docs/adr/0007-endurecimiento-api.md)).
- **Sin módulos financieros:** el avance es físico; los presupuestos 5D pertenecen al Lote E del TFM.

## Documentación

| Documento                                                    | Para qué                                           |
| ------------------------------------------------------------ | -------------------------------------------------- |
| [`docs/LOCAL_SETUP.md`](docs/LOCAL_SETUP.md)                 | Instalación desde cero y problemas frecuentes      |
| [`docs/GUIA_PASEO_COMPLETO.md`](docs/GUIA_PASEO_COMPLETO.md) | Recorrido del trámite, perfil por perfil           |
| [`docs/adr/`](docs/adr/README.md)                            | Decisiones de arquitectura                         |
| [`docs/api-contract.md`](docs/api-contract.md)               | Endpoints                                          |
| [`docs/ENGINEERING.md`](docs/ENGINEERING.md)                 | Políticas de Git, pruebas, seguridad y multiagente |
| [`docs/BRANDING.md`](docs/BRANDING.md)                       | Identidad visual Costasur                          |
