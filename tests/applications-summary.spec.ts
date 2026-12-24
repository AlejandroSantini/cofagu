import { test, expect, type Page } from "@playwright/test";
import { apiError, fulfill, loginAs } from "./utils";

/**
 * "Postulaciones por Transportista" — GET /carriers/applications-summary.
 *
 * Origen: Tano preguntó si se podía sacar, por transportista, cuántas veces se
 * postuló cada uno y cuántas le aceptaron y cuántas no. Los totales los
 * calcula el backend; búsqueda, fechas y paginación van server-side.
 */
const ROWS = [
  { carrierId: 1, carrierName: " Aguirre Hnos", total: 10, accepted: 6, rejected: 1, cancelled: 2, pending: 1 },
  { carrierId: 2, carrierName: "Bertolini SRL", total: 4, accepted: 0, rejected: 3, cancelled: 1, pending: 0 },
];

type Query = Record<string, string>;

/** Mockea el endpoint y guarda los query params de cada pedido. */
async function mockSummary(page: Page, respond: (q: Query) => { data: unknown[]; total: number }) {
  const calls: Query[] = [];
  await page.route("**/api/carriers/applications-summary**", (route) => {
    const q = Object.fromEntries(new URL(route.request().url()).searchParams);
    calls.push(q);
    const { data, total } = respond(q);
    return fulfill(route, { success: true, data, pagination: { total, page: Number(q.page ?? 1), limit: Number(q.limit ?? 20) } });
  });
  return calls;
}

test.describe("Postulaciones por Transportista", () => {
  test("muestra los totales por transportista y el % de aceptadas junto a las aceptadas", async ({ page }) => {
    await loginAs(page, "ADMIN");
    const calls = await mockSummary(page, () => ({ data: ROWS, total: 2 }));

    await page.goto("/applications-summary");
    await expect(page.getByRole("heading", { name: "Postulaciones por Transportista" })).toBeVisible();

    const aguirre = page.getByRole("row", { name: /Aguirre Hnos/ });
    await expect(aguirre).toContainText("10");
    await expect(aguirre).toContainText("6");
    await expect(aguirre).toContainText("60%");
    await expect(page.getByRole("row", { name: /Bertolini SRL/ })).toContainText("0%");
    await expect(page.getByText("Total: 2", { exact: true })).toBeVisible();

    expect(calls[0]).toMatchObject({ page: "1", limit: "20" });
    expect(calls[0].search).toBeUndefined();
    expect(calls[0].from).toBeUndefined();
  });

  test("el buscador y las fechas se mandan al backend y vuelven a la página 1", async ({ page }) => {
    await loginAs(page, "ADMIN");
    const many = Array.from({ length: 20 }, (_, i) => ({ ...ROWS[0], carrierId: 100 + i, carrierName: `Transporte ${i}` }));
    const calls = await mockSummary(page, (q) => {
      if (q.search === "bert") return { data: [ROWS[1]], total: 1 };
      return { data: many, total: 45 };
    });

    await page.goto("/applications-summary");
    await expect(page.getByText("Total: 45", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "2", exact: true }).click();
    await expect.poll(() => calls.at(-1)?.page).toBe("2");

    await page.getByLabel("Desde").fill("2026-12-01");
    await page.getByLabel("Hasta").fill("2026-12-31");
    await expect.poll(() => calls.at(-1)).toMatchObject({ page: "1", from: "2026-12-01", to: "2026-12-31" });

    await page.getByPlaceholder("Buscar transportista...").fill("bert");
    await expect(page.getByRole("row", { name: /Bertolini SRL/ })).toBeVisible();
    await expect(page.getByText("Total: 1", { exact: true })).toBeVisible();
    expect(calls.at(-1)).toMatchObject({ search: "bert", from: "2026-12-01", to: "2026-12-31", page: "1" });

    await page.getByRole("button", { name: "Limpiar fechas" }).click();
    await expect.poll(() => calls.at(-1)?.from).toBeUndefined();
    expect(calls.at(-1)).toMatchObject({ search: "bert" });
  });

  test("con 'desde' posterior a 'hasta' avisa y no consulta al backend", async ({ page }) => {
    await loginAs(page, "ADMIN");
    const calls = await mockSummary(page, () => ({ data: ROWS, total: 2 }));

    await page.goto("/applications-summary");
    await expect(page.getByRole("row", { name: /Aguirre Hnos/ })).toBeVisible();
    const before = calls.length;

    await page.getByLabel("Hasta").fill("2026-12-01");
    await expect.poll(() => calls.length).toBe(before + 1);
    await page.getByLabel("Desde").fill("2026-12-20");

    await expect(page.getByText('"Desde" no puede ser posterior a "Hasta".')).toBeVisible();
    await expect(page.getByText("Corregí el rango de fechas.")).toBeVisible();
    await page.waitForTimeout(500);
    expect(calls.length).toBe(before + 1);
  });

  test("un error del backend se muestra", async ({ page }) => {
    await loginAs(page, "ADMIN");
    await page.route("**/api/carriers/applications-summary**", (r) => fulfill(r, apiError("Algo salió mal"), 500));
    await page.goto("/applications-summary");
    await expect(page.getByText("Algo salió mal")).toBeVisible();
  });

  for (const role of ["LOGISTICS", "OPERATOR"] as const) {
    test(`${role} lo ve en el menú y puede abrirlo`, async ({ page }) => {
      await loginAs(page, role);
      await mockSummary(page, () => ({ data: [], total: 0 }));
      await page.goto("/applications-summary");
      await expect(page.getByText("Todavía no hay postulaciones.")).toBeVisible();
      await expect(page.getByRole("button", { name: "Postulaciones por Transportista" }).first()).toBeVisible();
    });
  }

  test("un transportista no lo ve en el menú", async ({ page }) => {
    await loginAs(page, "CARRIER");
    await page.goto("/notifications");
    await expect(page.getByRole("button", { name: "Notificaciones" }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Postulaciones por Transportista" })).toHaveCount(0);
  });
});
