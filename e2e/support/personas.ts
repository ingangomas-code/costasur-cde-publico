import { expect, type Page } from "@playwright/test";

/*
 * Las 13 personas del selector «Perfil de Demostración» (DEMO_PROFILES de web/src/app/areas.ts),
 * con el área donde aterrizan y el encabezado principal de esa portada.
 */
export interface Persona {
  /** Valor del <select> de la entrada y de la TopBar. */
  value: string;
  label: string;
  role: string;
  displayName: string;
  home: string;
  /** Encabezado principal (h1) de la portada del área. */
  heading: string;
  /** Ruta de otra área que esta persona no puede abrir. */
  forbidden: string;
}

export const PERSONAS: Persona[] = [
  {
    value: "propietario",
    label: "Propietario",
    role: "propietario",
    displayName: "Propietario Demo",
    home: "/propietario/mis-propiedades",
    heading: "Mis Propiedades",
    forbidden: "/control-obras",
  },
  {
    value: "legal",
    label: "Departamento Legal",
    role: "legal",
    displayName: "Legal Demo",
    home: "/legal",
    heading: "Dashboard Departamento Legal",
    forbidden: "/electrica",
  },
  {
    value: "arquitectura",
    label: "Departamento de Arquitectura",
    role: "revision_tecnica",
    displayName: "Revisión Técnica Demo",
    home: "/revision-tecnica",
    heading: "Dashboard Arquitectura",
    forbidden: "/admin",
  },
  {
    value: "arquitecto",
    label: "Arquitecto",
    role: "arquitecto",
    displayName: "Arquitecto Demo",
    home: "/arquitecto/mis-proyectos",
    heading: "Mis Proyectos",
    forbidden: "/revision-tecnica",
  },
  {
    value: "contratista",
    label: "Contratista",
    role: "contratista",
    displayName: "Contratista Demo",
    home: "/contratista/obras-activas",
    heading: "Mis Proyectos",
    forbidden: "/control-obras",
  },
  {
    value: "obras",
    label: "Control de Obras",
    role: "control_obras",
    displayName: "Control de Obras Demo",
    home: "/control-obras",
    heading: "Dashboard Control de Obras",
    forbidden: "/propietario/mis-propiedades",
  },
  {
    value: "electrica",
    label: "Electricidad",
    role: "electrica",
    displayName: "Electricidad Demo",
    home: "/electrica",
    heading: "Dashboard Ingeniería Eléctrica",
    forbidden: "/hidrosanitaria",
  },
  {
    value: "hidrosanitaria",
    label: "Hidrosanitaria",
    role: "hidrosanitaria",
    displayName: "Hidrosanitaria Demo",
    home: "/hidrosanitaria",
    heading: "Dashboard Ingeniería Hidrosanitaria",
    forbidden: "/paisajismo",
  },
  {
    value: "paisajismo",
    label: "Paisajismo",
    role: "paisajismo",
    displayName: "Paisajismo Demo",
    home: "/paisajismo",
    heading: "Dashboard Paisajismo",
    forbidden: "/mensura",
  },
  {
    value: "mensura",
    label: "Mensura",
    role: "mensura",
    displayName: "Mensura Demo",
    home: "/mensura",
    heading: "Dashboard Mensura",
    forbidden: "/seguridad",
  },
  {
    value: "seguridad",
    label: "Seguridad",
    role: "seguridad",
    displayName: "Seguridad Demo",
    home: "/seguridad",
    heading: "Dashboard Seguridad y Guardianes",
    forbidden: "/legal",
  },
  {
    value: "admin",
    label: "Administración General",
    role: "admin_general",
    displayName: "Administrador General Demo",
    home: "/admin",
    heading: "Supervisión de departamentos",
    forbidden: "/gobernanza",
  },
  {
    value: "gobernanza",
    label: "Gobernanza",
    role: "gobernanza",
    displayName: "Gobernanza Demo",
    home: "/gobernanza",
    heading: "Administración de usuarios",
    forbidden: "/admin",
  },
];

export function persona(value: string): Persona {
  const found = PERSONAS.find((item) => item.value === value);
  if (!found) throw new Error(`Persona demo desconocida: ${value}`);
  return found;
}

/** Entra desde la pantalla de entrada: «Perfil de Demostración» + «Iniciar Sesión». */
export async function loginFromEntry(page: Page, value: string) {
  const target = persona(value);
  await page.goto("/");
  await page.getByLabel("Perfil de Demostración").selectOption(value);
  await page.getByRole("button", { name: "Iniciar Sesión" }).click();
  await expect(page).toHaveURL(new RegExp(`${escape(target.home)}$`));
  await expect(page.getByRole("main")).toBeVisible();
}

/** Cambia de persona con el selector «Cambiar perfil de demostración» de la TopBar. */
export async function switchProfile(page: Page, value: string) {
  const target = persona(value);
  const select = page.getByRole("combobox", { name: "Cambiar perfil de demostración" });
  await expect(select).toBeEnabled();
  await select.selectOption(value);
  await expect(page).toHaveURL(new RegExp(`${escape(target.home)}$`));
  await expect(select).toHaveValue(value);
}

/** Entra como `value`: desde la TopBar si ya hay sesión, si no desde la entrada. */
export async function actAs(page: Page, value: string) {
  const select = page.getByRole("combobox", { name: "Cambiar perfil de demostración" });
  if (await select.isVisible()) {
    if ((await select.inputValue()) === value) return;
    await switchProfile(page, value);
  } else {
    await loginFromEntry(page, value);
  }
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
