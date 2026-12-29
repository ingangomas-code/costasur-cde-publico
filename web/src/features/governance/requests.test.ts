import { describe, expect, it } from "vitest";
import { buildRequestInput, canRequest, emptyDraft, isOpen, requestActions } from "./requests";

const governance = { id: "gov", roleKeys: ["gobernanza"] as const };
const admin = { id: "adm", roleKeys: ["admin_general"] as const };
const legal = { id: "leg", roleKeys: ["legal"] as const };

const request = (overrides: Partial<Parameters<typeof requestActions>[0]> = {}) => ({
  status: "submitted" as const,
  requested_by: "leg",
  target_role: "arquitecto" as const,
  ...overrides,
});

describe("estados de las solicitudes de gobernanza", () => {
  it("solo «enviada» y «en revisión» siguen abiertas", () => {
    expect(isOpen("submitted")).toBe(true);
    expect(isOpen("in_review")).toBe(true);
    expect(isOpen("approved")).toBe(false);
    expect(isOpen("rejected")).toBe(false);
    expect(isOpen("cancelled")).toBe(false);
  });

  it("Gobernanza revisa, aprueba y rechaza lo que pidió otra persona", () => {
    expect(requestActions(request(), governance)).toEqual({
      review: true,
      approve: true,
      reject: true,
      cancel: false,
      blockedReason: null,
    });
    const inReview = requestActions(request({ status: "in_review" }), governance);
    expect(inReview.review).toBe(false);
    expect(inReview.approve).toBe(true);
  });

  it("nadie resuelve su propia solicitud, pero puede retirarla", () => {
    const own = requestActions(request({ requested_by: "gov" }), governance);
    expect(own.approve).toBe(false);
    expect(own.reject).toBe(false);
    expect(own.cancel).toBe(true);
    expect(own.blockedReason).toMatch(/creada por ti/);
  });

  it("solo el Administrador General aprueba roles de administración o gobernanza", () => {
    const toGov = request({ target_role: "gobernanza" });
    const byGovernance = requestActions(toGov, governance);
    expect(byGovernance.approve).toBe(false);
    expect(byGovernance.reject).toBe(true);
    expect(byGovernance.blockedReason).toMatch(/Administrador General/);
    expect(requestActions(toGov, admin).approve).toBe(true);
  });

  it("quien no gobierna no resuelve; una cerrada no admite acciones", () => {
    const asLegal = requestActions(request(), legal);
    expect(asLegal).toMatchObject({ review: false, approve: false, reject: false, cancel: true });
    const closed = requestActions(request({ status: "approved", requested_by: "gov" }), governance);
    expect(closed).toMatchObject({ approve: false, reject: false, cancel: false });
  });

  it("refleja quién puede pedir cada tipo", () => {
    expect(canRequest(legal, "ownership_transfer")).toBe(true);
    expect(canRequest({ id: "c", roleKeys: ["control_obras"] }, "role_assignment")).toBe(true);
    expect(canRequest({ id: "c", roleKeys: ["control_obras"] }, "ownership_transfer")).toBe(false);
    expect(canRequest({ id: "p", roleKeys: ["propietario"] }, "new_user")).toBe(false);
  });
});

describe("borrador de solicitud", () => {
  it("exige usuario y rol para una asignación y envía solo lo que aplica", () => {
    const missing = buildRequestInput(emptyDraft("role_assignment"));
    expect(missing.errors).toEqual({
      targetUserId: "Elige el usuario.",
      targetRole: "Elige el rol solicitado.",
    });

    const ok = buildRequestInput({
      ...emptyDraft("role_assignment"),
      targetUserId: "u1",
      targetRole: "arquitecto",
      targetEmail: "ignorado@costasur.com",
      notes: "  Arquitecto del expediente  ",
    });
    expect(ok.input).toEqual({
      requestType: "role_assignment",
      targetUserId: "u1",
      targetRole: "arquitecto",
      notes: "Arquitecto del expediente",
    });
  });

  it("valida correo y nombre en un alta y normaliza el correo", () => {
    const bad = buildRequestInput({ ...emptyDraft("new_user"), targetEmail: "no-es-correo" });
    expect(Object.keys(bad.errors ?? {})).toEqual(["targetEmail", "targetDisplayName"]);
    const ok = buildRequestInput({
      ...emptyDraft("new_user"),
      targetEmail: " Nueva.Persona@Costasur.com ",
      targetDisplayName: "Nueva Persona",
    });
    expect(ok.input).toEqual({
      requestType: "new_user",
      targetEmail: "nueva.persona@costasur.com",
      targetDisplayName: "Nueva Persona",
    });
  });

  it("una transferencia necesita activo y nuevo titular, sin rol ni departamento", () => {
    const ok = buildRequestInput({
      ...emptyDraft("ownership_transfer"),
      propertyId: "prop",
      targetUserId: "owner2",
      targetRole: "arquitecto",
      departmentId: "dep",
    });
    expect(ok.input).toEqual({
      requestType: "ownership_transfer",
      propertyId: "prop",
      targetUserId: "owner2",
    });
  });
});
