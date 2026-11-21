import { test, expect } from "@playwright/test";
import { apiOk, fulfill, loginAs } from "./utils";

/**
 * Pedido (audio WhatsApp, 2026-11-20): los transportistas no se dan cuenta
 * de que se les vence el seguro de carga, quieren trabajar y están
 * trabados. Hay que avisarles una semana antes. Y al admin, marcarle en
 * "Documentación" que hay pólizas nuevas para revisar.
 *
 * Además: con la póliza ya vencida el cartel rojo del Panel nunca salía
 * (el estado quedaba en 'PENDING' y el cartel solo miraba EXPIRED).
 */
const isoInDays = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(12, 0, 0, 0);
  return d.toISOString();
};

const truck = (id: number, plate: string, days: number, status = "APPROVED") => ({
  id,
  chassisPlate: plate,
  type: "TOLVA",
  capacity: 30000,
  carrierId: 10,
  cargoInsurancePolicy: "POL-" + id,
  cargoInsurancePhotoUrl: "https://x/p.jpg",
  cargoInsuranceExpiration: isoInDays(days),
  cargoInsuranceStatus: status,
});

async function mockDashboard(page: import("@playwright/test").Page, trucks: unknown[]) {
  await page.route("**/api/loads*", (r) => fulfill(r, apiOk([])));
  await page.route("**/api/trips*", (r) => fulfill(r, apiOk([])));
  await page.route("**/api/trucks*", (r) => fulfill(r, apiOk(trucks)));
}

test.describe("Seguro de carga — avisos de vencimiento", () => {
  test("CARRIER: aviso amarillo cuando el seguro vence dentro de 7 días", async ({ page }) => {
    await loginAs(page, "CARRIER");
    await mockDashboard(page, [truck(1, "AA111AA", 3), truck(2, "BB222BB", 60)]);

    await page.goto("/");

    const alert = page.getByTestId("insurance-expiring-alert");
    await expect(alert).toBeVisible();
    await expect(alert).toContainText("Seguro de carga por vencer");
    await expect(alert).toContainText("AA111AA (vence en 3 días");
    await expect(alert).not.toContainText("BB222BB");
    await expect(page.getByTestId("insurance-blocked-alert")).toHaveCount(0);
  });

  test("CARRIER: sin vencimientos cercanos no hay ningún aviso", async ({ page }) => {
    await loginAs(page, "CARRIER");
    await mockDashboard(page, [truck(1, "AA111AA", 30)]);

    await page.goto("/");

    await expect(page.getByText("Panel de Control").first()).toBeVisible();
    await expect(page.getByTestId("insurance-expiring-alert")).toHaveCount(0);
    await expect(page.getByTestId("insurance-blocked-alert")).toHaveCount(0);
  });

  test("CARRIER: con el seguro YA vencido sale el cartel rojo con la patente", async ({ page }) => {
    await loginAs(page, "CARRIER");
    await mockDashboard(page, [truck(1, "AA111AA", -2), truck(2, "BB222BB", 60)]);

    await page.goto("/");

    const alert = page.getByTestId("insurance-blocked-alert");
    await expect(alert).toBeVisible();
    await expect(alert).toContainText("AA111AA");
    await expect(alert).not.toContainText("BB222BB");
  });

  test("Camiones: la columna de seguro marca 'Vence en N días'", async ({ page }) => {
    await loginAs(page, "CARRIER");
    await page.route("**/api/trucks*", (r) => fulfill(r, apiOk([truck(1, "AA111AA", 5)])));

    await page.goto("/trucks");

    await expect(page.getByText("Vence en 5 días")).toBeVisible();
  });
});

test.describe("Documentación — pólizas nuevas para revisar (admin)", () => {
  test("el menú marca cuántas pólizas esperan revisión y la página lo avisa y las pone primero", async ({ page }) => {
    await loginAs(page, "ADMIN");
    await page.route("**/api/carriers*", (r) => fulfill(r, apiOk([])));
    const pending = { ...truck(2, "PEND222", 200, "PENDING"), carrier: { id: 10, name: "Transporte Nuevo" } };
    const approved = { ...truck(1, "OK111", 200), carrier: { id: 11, name: "Transporte Viejo" } };
    await page.route("**/api/trucks*", (r) => {
      const url = new URL(r.request().url());
      if (url.searchParams.get("insuranceStatus") === "PENDING") {
        return fulfill(r, { success: true, data: [pending], pagination: { total: 3, page: 1, limit: 1 } });
      }
      return fulfill(r, apiOk([approved, pending]));
    });

    await page.goto("/documents");

    await expect(page.getByTestId("documents-pending-badge")).toHaveText("3");
    await expect(page.getByTestId("documents-pending-alert")).toContainText("Hay 1 póliza nueva esperando tu revisión");
    const firstRow = page.locator("tbody tr").first();
    await expect(firstRow).toContainText("Transporte Nuevo");
  });

  test("sin pólizas pendientes no hay badge ni cartel", async ({ page }) => {
    await loginAs(page, "ADMIN");
    await page.route("**/api/carriers*", (r) => fulfill(r, apiOk([])));
    await page.route("**/api/trucks*", (r) => {
      const url = new URL(r.request().url());
      if (url.searchParams.get("insuranceStatus") === "PENDING") {
        return fulfill(r, { success: true, data: [], pagination: { total: 0, page: 1, limit: 1 } });
      }
      return fulfill(r, apiOk([{ ...truck(1, "OK111", 200), carrier: { id: 11, name: "Transporte Viejo" } }]));
    });

    await page.goto("/documents");

    await expect(page.getByText("Transporte Viejo")).toBeVisible();
    await expect(page.getByTestId("documents-pending-badge")).toHaveCount(0);
    await expect(page.getByTestId("documents-pending-alert")).toHaveCount(0);
  });
});

/**
 * En producción había 17 camiones con el seguro vencido que seguían en
 * APPROVED, y la columna "Estado Habilitación" los mostraba "Habilitado"
 * porque no miraba la fecha (2026-11-20).
 */
test.describe("Camiones — Estado Habilitación con el seguro vencido", () => {
  test("APPROVED pero vencido → Inhabilitado · Seguro vencido", async ({ page }) => {
    await loginAs(page, "ADMIN");
    await page.route("**/api/carriers*", (r) => fulfill(r, apiOk([])));
    await page.route("**/api/trucks*", (r) => fulfill(r, apiOk([truck(1, "AA111AA", -3)])));

    await page.goto("/trucks");

    const row = page.getByRole("row", { name: /AA111AA/ });
    await expect(row.getByText("Inhabilitado · Seguro vencido")).toBeVisible();
    await expect(row.getByText("Habilitado", { exact: true })).toHaveCount(0);
  });

  test("APPROVED y vigente (aunque venza hoy) → Habilitado", async ({ page }) => {
    await loginAs(page, "ADMIN");
    await page.route("**/api/carriers*", (r) => fulfill(r, apiOk([])));
    await page.route("**/api/trucks*", (r) => fulfill(r, apiOk([truck(1, "AA111AA", 0)])));

    await page.goto("/trucks");

    const row = page.getByRole("row", { name: /AA111AA/ });
    await expect(row.getByText("Habilitado", { exact: true })).toBeVisible();
    await expect(row.getByText("Vence hoy")).toBeVisible();
  });
});
