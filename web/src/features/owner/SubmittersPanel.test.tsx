import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { axeViolations } from "../../test/axe";
import { fakeSession, mockApi, renderWithProviders } from "../../test/utils";
import type { ProjectMember } from "../projects/api";
import { SubmittersPanel, submitterCandidates } from "./SubmittersPanel";

const member = (
  user_id: string,
  membership_role: ProjectMember["membership_role"],
  extra: Partial<ProjectMember> = {},
): ProjectMember => ({
  id: `m-${user_id}`,
  user_id,
  display_name: user_id,
  membership_role,
  department_id: null,
  status: "active",
  ...extra,
});

const members = [
  member("Propietaria", "propietario"),
  member("Arquitecto", "arquitecto", { can_submit: true }),
  member("Contratista", "contratista"),
  member("Revisión Técnica", "revisor"),
  member("Arquitecta pendiente", "arquitecto", { status: "pending" }),
];

describe("tramitador (R1.4)", () => {
  it("solo arquitecto, contratista y propietario activos pueden tramitar", () => {
    expect(submitterCandidates(members).map((m) => m.user_id)).toEqual([
      "Propietaria",
      "Arquitecto",
      "Contratista",
    ]);
  });

  it("marca al tramitador actual, admite dos como máximo y guarda la selección", async () => {
    const fetchMock = mockApi({ "/api/projects/p1/tramitadores": { submitters: [] } });
    const user = userEvent.setup();
    const { container } = renderWithProviders(
      <SubmittersPanel projectId="p1" members={members} />,
      { session: fakeSession(["propietario"]) },
    );
    expect(screen.getByText("Tramita")).toBeInTheDocument();
    const owner = screen.getByRole("checkbox", { name: /Propietaria/ });
    const contractor = screen.getByRole("checkbox", { name: /Contratista/ });
    await user.click(owner);
    expect(contractor).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Guardar tramitador" }));
    await waitFor(() => {
      const calls = fetchMock.mock.calls as unknown as [string, RequestInit | undefined][];
      const post = calls.find(
        ([url, init]) => url.endsWith("/tramitadores") && init?.method === "POST",
      );
      expect(JSON.parse(String(post?.[1]?.body))).toEqual({
        userIds: ["Arquitecto", "Propietaria"],
      });
    });
    expect(await axeViolations(container)).toEqual([]);
  });
});
