import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";

dotenv.config({ path: fileURLToPath(new URL("../../.env", import.meta.url)), quiet: true });

const schema = z.object({
  DATABASE_URL_APP: z
    .string()
    .default("postgres://cde_app:cde_app_local@localhost:55432/costasur_cde"),
  API_PORT: z.coerce.number().default(4000),
  // persona = selector sin contrasena (MVP, solo local). session = autenticacion real (futuro).
  CDE_AUTH_MODE: z.enum(["persona", "session"]).default("persona"),
  CDE_COOKIE_SECRET: z.string().default("cde-local-cookie-secret-cambiar-en-produccion"),
  CDE_STORAGE_DIR: z.string().default("./storage"),
  // Modelos IFC reales pesan 100+ MB: el tope cubre planos CAD y modelos BIM (ADR 0014).
  CDE_MAX_UPLOAD_MB: z.coerce.number().default(200),
  // Conversores del visor de planos y modelos (ADR 0014). Sin ellos, el DWG o el IFC se
  // guardan igual y se descargan; el visor explica que el servidor no puede convertirlos.
  // Ruta al ejecutable dwg2dxf de LibreDWG (relativa a la raíz del repo o absoluta).
  CDE_DWG2DXF: z.string().trim().optional(),
  // Python con IfcOpenShell para convertir IFC (pip install ifcopenshell).
  CDE_PYTHON: z.string().trim().default("python"),
  // Tiempo máximo de una conversión (segundos): un IFC de 135 MB tarda varios minutos.
  CDE_CONVERT_TIMEOUT_S: z.coerce.number().int().positive().default(900),
  NODE_ENV: z.string().default("development"),
  CDE_ALLOW_PERSONA_IN_PROD: z.stringbool().default(false),
  // Cabecera x-cde-user como identidad: solo para pruebas/depuración local (ver auth.ts).
  CDE_IDENTITY_HEADER: z.stringbool().default(false),
  LOG_LEVEL: z.string().default("info"),
  // Dirección pública de la web: el QR de los planos sellados apunta a {CDE_PUBLIC_URL}/verificar/…
  CDE_PUBLIC_URL: z.url().default("http://localhost:3000"),
  // Cuerpos JSON: los textos más largos del contrato rondan 5000 caracteres; 256 kB sobra.
  CDE_JSON_BODY_LIMIT_KB: z.coerce.number().int().positive().default(256),
  // Detrás de un proxy inverso (nginx, Caddy): true para tomar la IP de X-Forwarded-For.
  CDE_TRUST_PROXY: z.stringbool().default(false),
  // Límites de tasa por IP y minuto (ver api/src/lib/rate-limit.ts).
  CDE_RATE_LIMIT_ENABLED: z.stringbool().default(true),
  CDE_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(1200),
  CDE_RATE_LIMIT_PERSONA_MAX: z.coerce.number().int().positive().default(120),
  CDE_RATE_LIMIT_UPLOAD_MAX: z.coerce.number().int().positive().default(30),
  // Asistentes de IA (R5, ADR 0013). Sin clave, la IA queda apagada y el CDE funciona igual.
  // La clave solo vive en .env del servidor: nunca en el código ni en VITE_*.
  ANTHROPIC_API_KEY: z.string().trim().optional(),
  // Nombre alternativo de la misma clave (algunos .env la llaman así).
  CLAUDE_API_KEY: z.string().trim().optional(),
  // Modelo por función (ADR 0013): la revisión del takeoff pide precisión en la normativa;
  // el chat del propietario, rapidez y costo bajo.
  CDE_AI_MODEL_REVISION: z
    .enum(["claude-opus-5-5", "claude-sonnet-5-5"])
    .default("claude-opus-5-5"),
  CDE_AI_MODEL_ASISTENTE: z
    .enum(["claude-opus-5-5", "claude-sonnet-5-5"])
    .default("claude-sonnet-5-5"),
  // Tope de gasto estimado de todo el CDE por día (USD) y de llamadas por persona y día.
  CDE_AI_DAILY_USD: z.coerce.number().positive().default(3),
  CDE_AI_USER_DAILY_CALLS: z.coerce.number().int().positive().default(40),
  // Solo desarrollo y demostración: un modelo simulado y determinista, sin clave ni gasto.
  CDE_AI_SIMULADO: z.stringbool().default(false),
});

export const config = schema.parse(process.env);
config.ANTHROPIC_API_KEY ||= config.CLAUDE_API_KEY || undefined;
export type Config = typeof config;

// Guardia: el selector de persona no tiene contrasena; en produccion solo con permiso explicito.
if (
  config.NODE_ENV === "production" &&
  config.CDE_AUTH_MODE === "persona" &&
  !config.CDE_ALLOW_PERSONA_IN_PROD
) {
  throw new Error(
    "CDE_AUTH_MODE=persona no está permitido en producción. Usa autenticación real o fija CDE_ALLOW_PERSONA_IN_PROD=true conscientemente.",
  );
}
if (
  config.NODE_ENV === "production" &&
  config.CDE_COOKIE_SECRET.startsWith("cde-local-cookie-secret")
) {
  throw new Error("CDE_COOKIE_SECRET debe definirse en producción.");
}
if (config.NODE_ENV === "production" && config.CDE_IDENTITY_HEADER) {
  throw new Error("CDE_IDENTITY_HEADER no está permitido en producción.");
}

// Guardia: el modelo simulado de la IA es para desarrollo; nunca responde en producción.
if (config.NODE_ENV === "production" && config.CDE_AI_SIMULADO) {
  throw new Error("CDE_AI_SIMULADO no se permite en producción");
}
