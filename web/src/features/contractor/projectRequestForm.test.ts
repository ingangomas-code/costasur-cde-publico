import { describe, expect, it } from "vitest";
import {
  EMPTY_PROJECT_REQUEST,
  toProjectRequestInput,
  validateProjectRequest,
} from "./projectRequestForm";

const valid = {
  ...EMPTY_PROJECT_REQUEST,
  propertyReference: " DEMO-VILLA-001 ",
  projectTitle: "Remodelación de terraza",
  estimatedDuration: "12 semanas",
  ownerName: "Propietario Demo",
  ownerEmail: "owner.demo@costasur.com",
  companyName: "Constructora Demo",
  workItems: "Demolición de pérgola\nNueva losa",
};

describe("solicitud de proyecto nuevo del contratista", () => {
  it("exige los campos obligatorios del contrato", () => {
    expect(Object.keys(validateProjectRequest(EMPTY_PROJECT_REQUEST)).sort()).toEqual(
      [
        "companyName",
        "estimatedDuration",
        "ownerEmail",
        "ownerName",
        "projectTitle",
        "propertyReference",
        "workItems",
      ].sort(),
    );
  });

  it("valida correos y límites de longitud", () => {
    expect(validateProjectRequest({ ...valid, ownerEmail: "no-es-correo" })).toHaveProperty(
      "ownerEmail",
    );
    expect(validateProjectRequest({ ...valid, architectEmail: "x@" })).toHaveProperty(
      "architectEmail",
    );
    expect(validateProjectRequest({ ...valid, propertyReference: "x".repeat(61) })).toHaveProperty(
      "propertyReference",
    );
    expect(validateProjectRequest(valid)).toEqual({});
  });

  it("recorta textos y omite los opcionales vacíos", () => {
    const input = toProjectRequestInput(valid);
    expect(input.propertyReference).toBe("DEMO-VILLA-001");
    expect(input).not.toHaveProperty("architectEmail", null);
    expect(input.architectEmail).toBeUndefined();
    expect(input.companyPhone).toBeUndefined();
  });
});
