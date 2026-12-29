import type {
  PropertiesResponse,
  Property,
  PropertyDetail,
  PropertyDetailResponse,
  PropertyListItem,
  PropertyResponse,
} from "@cde/shared";
import { ADJACENT_TO, BUILD_STATUSES, PROPERTY_STATUSES, PROPERTY_TYPES } from "@cde/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { withUser } from "../db.js";
import { decodeCursor, keysetParams, pageQuerySchema, toPage } from "../lib/pagination.js";
import { HttpError, requireUser } from "../lib/request.js";
import { idParams, nonEmptyPatch, requiredText } from "../lib/validation.js";

// Inventario de activos: la entidad permanente. Lectura con RLS; altas y correcciones
// solo Gobernanza/Administracion (politicas properties_insert/update). El historial lo
// escribe el trigger internal.properties_history.

const LIST_SQL = `
  select p.*,
         p.property_code as cursor_key,
         coalesce((
           select jsonb_agg(jsonb_build_object(
                    'id', pr.id, 'project_code', pr.project_code, 'title', pr.title,
                    'phase', pr.phase, 'operational_status', pr.operational_status,
                    'progress_percent', pr.progress_percent
                  ) order by pr.created_at, pr.id)
           from public.projects pr
           where pr.property_id = p.id
             and pr.phase <> 'archivo'
             and pr.operational_status <> 'archivada'
         ), '[]'::jsonb) as projects
  from public.properties p
  where ($1::text is null or (p.property_code, p.id) > ($1::text, $2::uuid))
  order by p.property_code, p.id
  limit $3
`;

const DETAIL_SQL = `
  select p.*,
         coalesce((
           select jsonb_agg(jsonb_build_object(
                    'id', pr.id, 'project_code', pr.project_code, 'title', pr.title,
                    'project_type', pr.project_type, 'phase', pr.phase,
                    'cde_status', pr.cde_status, 'operational_status', pr.operational_status,
                    'progress_percent', pr.progress_percent, 'created_at', pr.created_at
                  ) order by pr.created_at desc, pr.id desc)
           from public.projects pr
           where pr.property_id = p.id
         ), '[]'::jsonb) as projects,
         coalesce((
           select jsonb_agg(jsonb_build_object(
                    'id', e.id, 'event_type', e.event_type, 'changes', e.changes,
                    'comment', e.comment, 'actor_id', e.actor_id, 'actor_name', e.actor_name,
                    'created_at', e.created_at
                  ) order by e.created_at desc, e.id desc)
           from (
             select pe.*, a.display_name as actor_name
             from public.property_events pe
             left join public.profiles a on a.id = pe.actor_id
             where pe.property_id = p.id
             order by pe.created_at desc, pe.id desc
             limit 100
           ) e
         ), '[]'::jsonb) as history,
         (select to_jsonb(s) from app.property_setbacks(p.id) s) as setbacks,
         (select jsonb_build_object(
                   'id', sr.id, 'name', sr.name, 'typology', sr.typology,
                   'max_height_m', sr.max_height_m, 'max_levels', sr.max_levels,
                   'max_npt_m', sr.max_npt_m, 'flat_roof_max_pct', sr.flat_roof_max_pct,
                   'is_villa_point', sr.is_villa_point)
            from kb.sector_rules sr where sr.id = p.sector_id) as sector_rule
  from public.properties p
  where p.id = $1
`;

const INSERT_SQL = `
  insert into public.properties (
    property_code, property_type, name, address, sector, owner_user_id,
    area_m2, latitude, longitude, status, legal_reference, data_source, build_status, sector_id
  ) values (
    $1, $2, $3, $4,
    coalesce($5, (select s.name from kb.sector_rules s where s.id = $14)),
    $6, $7, $8, $9, $10, $11, $12, $13, $14
  )
  returning *
`;

// Una sola sentencia fija: cada columna cambia solo si la clave viene en el JSON ($2).
// Permite poner valores a null sin construir SQL dinamico.
const UPDATE_SQL = `
  update public.properties p set
    property_type = case when $2::jsonb ? 'property_type' then $2::jsonb ->> 'property_type' else p.property_type end,
    name = case when $2::jsonb ? 'name' then $2::jsonb ->> 'name' else p.name end,
    address = case when $2::jsonb ? 'address' then $2::jsonb ->> 'address' else p.address end,
    sector = case when $2::jsonb ? 'sector' then $2::jsonb ->> 'sector' else p.sector end,
    owner_user_id = case when $2::jsonb ? 'owner_user_id'
                         then ($2::jsonb ->> 'owner_user_id')::uuid else p.owner_user_id end,
    area_m2 = case when $2::jsonb ? 'area_m2' then ($2::jsonb ->> 'area_m2')::numeric else p.area_m2 end,
    latitude = case when $2::jsonb ? 'latitude' then ($2::jsonb ->> 'latitude')::numeric else p.latitude end,
    longitude = case when $2::jsonb ? 'longitude' then ($2::jsonb ->> 'longitude')::numeric else p.longitude end,
    status = case when $2::jsonb ? 'status' then $2::jsonb ->> 'status' else p.status end,
    legal_reference = case when $2::jsonb ? 'legal_reference'
                           then $2::jsonb ->> 'legal_reference' else p.legal_reference end,
    data_source = case when $2::jsonb ? 'data_source' then $2::jsonb ->> 'data_source' else p.data_source end
  where p.id = $1
  returning *
`;

const nullableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((value) => (value === "" ? null : value));

const fields = {
  propertyType: z.enum(PROPERTY_TYPES),
  name: requiredText(200),
  address: nullableText(300),
  sector: nullableText(120),
  ownerUserId: z.uuid().nullable().optional(),
  areaM2: z.number().positive().max(10_000_000).nullable().optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  legalReference: nullableText(300),
  dataSource: nullableText(300),
};

const createSchema = z.object({
  buildStatus: z.enum(BUILD_STATUSES).default("solar"),
  sectorId: z
    .string()
    .regex(/^[a-z0-9-]{2,60}$/)
    .nullable()
    .optional(),
  propertyCode: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9-]{1,39}$/, "Código de activo inválido")
    .transform((value) => value.toUpperCase()),
  ...fields,
  status: z.enum(["active", "pending_validation"]).default("active"),
});

const updateSchema = nonEmptyPatch(
  z.object({
    propertyType: fields.propertyType.optional(),
    name: fields.name.optional(),
    address: fields.address,
    sector: fields.sector,
    ownerUserId: fields.ownerUserId,
    areaM2: fields.areaM2,
    latitude: fields.latitude,
    longitude: fields.longitude,
    legalReference: fields.legalReference,
    dataSource: fields.dataSource,
    status: z.enum(PROPERTY_STATUSES).optional(),
  }),
);

const COLUMN_OF: Record<string, string> = {
  propertyType: "property_type",
  name: "name",
  address: "address",
  sector: "sector",
  ownerUserId: "owner_user_id",
  areaM2: "area_m2",
  latitude: "latitude",
  longitude: "longitude",
  legalReference: "legal_reference",
  dataSource: "data_source",
  status: "status",
};

const meters = (max: number) => z.number().positive().max(max).nullable().optional();
const polygon = z
  .object({
    type: z.literal("Polygon"),
    coordinates: z.array(z.array(z.tuple([z.number(), z.number()])).min(4)).min(1),
  })
  .nullable()
  .optional();

const terrainSchema = nonEmptyPatch(
  z.object({
    sectorId: z
      .string()
      .regex(/^[a-z0-9-]{2,60}$/)
      .nullable()
      .optional(),
    areaM2: fields.areaM2,
    lotFrontM: meters(5000),
    lotDepthM: meters(5000),
    lotPolygon: polygon,
    adjacentTo: z.enum(ADJACENT_TO).nullable().optional(),
    meanElevationM: z.number().min(-50).max(500).nullable().optional(),
    elevationDropM: z.number().min(0).max(200).nullable().optional(),
    neighbors: nullableText(500),
    easements: nullableText(500),
    mergedLots: z.number().int().min(1).max(4).optional(),
    setbackOverrides: z
      .object({
        front: z.number().min(0).max(100),
        rear: z.number().min(0).max(100),
        side: z.number().min(0).max(100),
      })
      .partial()
      .nullable()
      .optional(),
    cadastralDesignation: nullableText(200),
  }),
);

const TERRAIN_COLUMN_OF: Record<string, string> = {
  sectorId: "sector_id",
  areaM2: "area_m2",
  lotFrontM: "lot_front_m",
  lotDepthM: "lot_depth_m",
  lotPolygon: "lot_polygon",
  adjacentTo: "adjacent_to",
  meanElevationM: "mean_elevation_m",
  elevationDropM: "elevation_drop_m",
  neighbors: "neighbors",
  easements: "easements",
  mergedLots: "merged_lots",
  setbackOverrides: "setback_overrides",
  cadastralDesignation: "cadastral_designation",
};

const buildStatusSchema = z.object({
  buildStatus: z.enum(BUILD_STATUSES),
  reason: z.string().trim().min(5, "Indica el motivo del cambio").max(500),
});

/** Tope de seguridad del mapa: muy por encima del inventario real de Casa de Campo. */
const MAP_LIMIT = 5000;

/** FK de propietario inexistente (23503) y codigo duplicado (23505) con mensajes propios. */
function mapPropertyWriteError(error: unknown): never {
  const code = (error as { code?: string } | null)?.code;
  if (code === "23503") throw new HttpError(400, "El propietario indicado no existe");
  if (code === "23505") throw new HttpError(409, "Ya existe un activo con ese código");
  throw error;
}

export async function propertyRoutes(app: FastifyInstance) {
  app.get("/api/properties", async (request): Promise<PropertiesResponse> => {
    const userId = requireUser(request);
    const { limit, cursor } = pageQuerySchema.parse(request.query);
    const rows = await withUser(userId, async (db) => {
      const result = await db.query<PropertyListItem & { cursor_key: string }>(
        LIST_SQL,
        keysetParams(decodeCursor(cursor), limit),
      );
      return result.rows;
    });
    const page = toPage(rows, limit);
    return { properties: page.items, nextCursor: page.nextCursor };
  });

  // Inventario completo para el mapa (sin paginar; con RLS). Con el CDE poblado son ~765 activos.
  app.get("/api/properties/mapa", async (request): Promise<PropertiesResponse> => {
    const userId = requireUser(request);
    const rows = await withUser(userId, async (db) => {
      const result = await db.query<PropertyListItem & { cursor_key: string }>(LIST_SQL, [
        null,
        null,
        MAP_LIMIT,
      ]);
      return result.rows;
    });
    return { properties: rows.map(({ cursor_key: _cursor, ...rest }) => rest), nextCursor: null };
  });

  app.get("/api/properties/:id", async (request): Promise<PropertyDetailResponse> => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const property = await withUser(userId, async (db) => {
      const result = await db.query<PropertyDetail>(DETAIL_SQL, [id]);
      return result.rows[0];
    });
    if (!property) throw new HttpError(404, "El activo no existe o no es visible");
    return { property };
  });

  app.post("/api/properties", async (request, reply): Promise<PropertyResponse> => {
    const userId = requireUser(request);
    const input = createSchema.parse(request.body);
    const property = await withUser(userId, async (db) => {
      const result = await db
        .query<Property>(INSERT_SQL, [
          input.propertyCode,
          input.propertyType,
          input.name,
          input.address ?? null,
          input.sector ?? null,
          input.ownerUserId ?? null,
          input.areaM2 ?? null,
          input.latitude ?? null,
          input.longitude ?? null,
          input.status,
          input.legalReference ?? null,
          input.dataSource ?? null,
          input.buildStatus,
          input.sectorId ?? null,
        ])
        .catch(mapPropertyWriteError);
      return result.rows[0];
    });
    reply.code(201);
    return { property: property as Property };
  });

  app.patch("/api/properties/:id", async (request): Promise<PropertyResponse> => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = updateSchema.parse(request.body);
    const changes: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input)) {
      const column = COLUMN_OF[key];
      if (column && value !== undefined) changes[column] = value;
    }

    const property = await withUser(userId, async (db) => {
      const visible = await db.query("select 1 from public.properties where id = $1", [id]);
      if (!visible.rowCount) throw new HttpError(404, "El activo no existe o no es visible");
      const result = await db
        .query<Property>(UPDATE_SQL, [id, JSON.stringify(changes)])
        .catch(mapPropertyWriteError);
      // RLS filtra el UPDATE en silencio: visible pero sin filas = sin permiso.
      if (!result.rowCount) {
        throw new HttpError(403, "Solo Gobernanza o Administración pueden corregir el activo");
      }
      return result.rows[0];
    });
    return { property: property as Property };
  });

  // Datos del terreno (R1.1): Mensura, Legal o Gobernanza, mediante app.set_property_terrain.
  app.patch("/api/properties/:id/terreno", async (request): Promise<PropertyResponse> => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = terrainSchema.parse(request.body);
    const patch: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input)) {
      if (value !== undefined) patch[TERRAIN_COLUMN_OF[key] as string] = value;
    }
    const property = await withUser(userId, async (db) => {
      const result = await db.query<Property>(
        "select * from app.set_property_terrain($1, $2::jsonb)",
        [id, JSON.stringify(patch)],
      );
      return result.rows[0];
    });
    return { property: property as Property };
  });

  // Estatus solar <-> villa (R1.1, R3.3): Control de Obras o Gobernanza, con motivo.
  app.post("/api/properties/:id/estatus", async (request): Promise<PropertyResponse> => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = buildStatusSchema.parse(request.body);
    const property = await withUser(userId, async (db) => {
      const result = await db.query<Property>(
        "select * from app.set_property_build_status($1, $2, $3)",
        [id, input.buildStatus, input.reason],
      );
      return result.rows[0];
    });
    return { property: property as Property };
  });
}
