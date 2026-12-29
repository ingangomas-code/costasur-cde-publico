// Completa el Registro de Obra 01.05 (R3.1, migración 0064) con SQL directo, para las pruebas
// que necesitan aprobar el inicio de obra. `exec(userId, sql, params)` ejecuta como esa persona.
import { randomUUID } from "node:crypto";

async function registerDoc(exec, userId, projectId, category, title) {
  const documentId = randomUUID();
  const versionId = randomUUID();
  await exec(
    userId,
    "select app.register_document($1,$2,$3,$4,$5,null,false,'doc.pdf','application/pdf',1024,$6,$7)",
    [
      documentId,
      versionId,
      projectId,
      category,
      title,
      "c".repeat(64),
      `${projectId}/${documentId}/${versionId}_doc.pdf`,
    ],
  );
}

export async function completeRegistrationSql(exec, { owner, contractor, control }, projectId) {
  await exec(
    contractor,
    `select app.save_works_registration($1, null, (current_date + 300), '1-00-00000-1',
       'Ing. Tomás Rivas Almonte', 'PC-2026-0042', 'Pintura general e impermeabilización del techo.')`,
    [projectId],
  );
  await registerDoc(exec, contractor, projectId, "cronograma", "Cronograma de obra");
  await registerDoc(exec, contractor, projectId, "comprobante_tasa", "Comprobante tasa");
  await exec(owner, "select app.accept_works_registration($1)", [projectId]);
  await exec(contractor, "select app.accept_works_registration($1)", [projectId]);
  await exec(control, "select app.record_registration_check($1, 'no_objecion', null, null)", [
    projectId,
  ]);
  await exec(
    control,
    "select app.record_registration_check($1, 'reunion_sitio', current_date, null)",
    [projectId],
  );
  const { rows } = await exec(control, "select app.works_registration_status($1) as s", [
    projectId,
  ]);
  // R4.3: en un mantenimiento, Control valida que el alcance es de mantenimiento.
  if (rows[0].s.minor_works) {
    await exec(control, "select app.record_registration_check($1, 'alcance', null, null)", [
      projectId,
    ]);
  }
  if (rows[0].s.induction_required) {
    await exec(
      control,
      "select app.record_registration_check($1, 'induccion', current_date, null)",
      [projectId],
    );
  }
}
