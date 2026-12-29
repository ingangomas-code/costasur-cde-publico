# ADR 0002 — Modo persona sin contraseña detrás de un adaptador de identidad

- **Estado:** aceptada (Ola 0, noviembre de 2026)
- **Ámbito:** `api/src/auth.ts`, `api/src/config.ts`, `api/src/routes/auth.ts`, `web/src/lib/session.tsx`

## Contexto

Para el TFM y las demostraciones hay que saltar entre los 13 roles en segundos. Un login con contraseña por persona entorpece la demo y no aporta nada mientras el sistema corre en local con datos ficticios. Pero los **permisos** sí deben ser los reales: si la demo usara un «modo dios», no demostraría nada.

## Decisión

- `CDE_AUTH_MODE=persona` (valor por defecto en local): un **selector de persona** fija una cookie firmada (`cde_persona`, `httpOnly`, `SameSite=Lax`) con el id del usuario. No hay contraseña, pero los usuarios, roles, membresías y políticas RLS son los mismos que en producción.
- Toda la API obtiene la identidad con `identity.resolve(request)`; ningún módulo lee cookies ni cabeceras por su cuenta. Sustituir el modo persona por autenticación real (sesión con contraseña, invitación, SSO) es implementar otro `IdentityProvider` en `api/src/auth.ts`.
- La cabecera `x-cde-user` existe solo en modo persona, para pruebas y agentes.
- **Guardas:** la API se niega a arrancar con `NODE_ENV=production` y modo persona salvo `CDE_ALLOW_PERSONA_IN_PROD=true` explícito, y exige un `CDE_COOKIE_SECRET` propio en producción.
- `POST /api/auth/persona` tiene un límite de tasa propio (ADR 0007) y solo acepta personas demo (`app.list_demo_personas()`).

## Consecuencias

- La demo es fluida y honesta: el propietario no ve el dashboard global, el contratista no ve informes de inspección internos, etc., porque lo impide la base de datos.
- **No debe exponerse fuera de local en modo persona.** Cualquiera que alcance la API podría elegir una persona demo.
- Cualquier cambio en `auth.ts`, en la cookie o en `x-cde-user` es **sensible** (identidad).

## Alternativas descartadas

- **Login real desde el principio:** retrasa el núcleo y complica la demo sin ganancia en local.
- **Usuario administrador para la demo:** no demostraría la matriz de permisos.
