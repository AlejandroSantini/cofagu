import { test, expect, type Page } from "@playwright/test";
import { apiOk, fulfill, loginAs } from "./utils";

/**
 * Reporte por audio (2026-12-14): un transporte con postulación automática
 * no se pudo postular, "le saltó un cartel rojo que no alcanzó a leer", con
 * sus dos camiones. Dos causas del lado del front:
 *   1. El cartel de rechazo se iba solo, y con el error de seguro además la
 *      app saltaba a /trucks a los 3s. Ahora queda fijo hasta cerrarlo.
 *   2. Un seguro APROBADO pero VENCIDO se mostraba como válido: el camión se
 *      podía elegir y el backend lo rechazaba. Ahora aparece bloqueado.
 */
const TRIP = {
  id: 1,
  status: "ACTIVE",
  origin: "Campo A",
  destination: "Planta",
  rate: 5000,
  maxTrucks: 2,
  applications: [],
  loads: [],
};

const DAY = 24 * 3600 * 1000;
const FAR_FUTURE = new Date(Date.now() + 365 * DAY).toISOString();
const YESTERDAY = new Date(Date.now() - 2 * DAY).toISOString();

async function mockCarrier(page: Page, trucks: object[]) {
  await page.route("**/api/drivers*", (r) =>
    fulfill(r, apiOk([{ id: 3, name: "Juan Perez", dni: "30111222", carrierId: 10 }])),
  );
  await page.route("**/api/trucks*", (r) => fulfill(r, apiOk(trucks)));
}

async function openApplyModal(page: Page) {
  await page.goto("/loads/1?type=trip");
  await page.getByRole("button", { name: "Postularse a este viaje" }).click();
  await expect(page.getByText("Postularse a Viaje")).toBeVisible();
  await expect(page.locator("select").first().locator("option", { hasText: "Juan Perez" })).toHaveCount(1);
}

test.describe("Postularse: el rechazo se puede leer y el seguro vencido se ve antes", () => {
  test("el cartel rojo del rechazo queda fijo y no salta a Camiones", async ({ page }) => {
    await loginAs(page, "CARRIER", { carrierId: 10 });
    await page.route("**/api/trips/1", (r) => fulfill(r, apiOk(TRIP)));
    await page.route("**/api/trips/1/apply", (r) =>
      fulfill(r, { error: "El seguro de carga del camión no está vigente" }, 400),
    );
    await mockCarrier(page, [
      {
        id: 5,
        chassisPlate: "AB123CD",
        type: "TOLVA",
        carrierId: 10,
        cargoInsuranceStatus: "APPROVED",
        cargoInsuranceExpiration: FAR_FUTURE,
      },
    ]);

    await page.clock.install();
    await openApplyModal(page);
    await page.locator("select").first().selectOption("3");
    await page.locator("select").nth(1).selectOption("5");
    await page.getByRole("button", { name: "Confirmar" }).click();

    const alert = page.getByRole("alert").filter({ hasText: "El seguro de carga del camión no está vigente" });
    await expect(alert).toBeVisible();

    // Antes: a los 3s saltaba a /trucks, y el toast se cerraba a los ~7s.
    await page.clock.runFor(15000);
    await expect(alert).toBeVisible();
    await expect(page).toHaveURL(/\/loads\/1/);

    // Se cierra solo cuando el usuario toca la X.
    await alert
      .locator("xpath=ancestor::div[contains(@class,'z-[9999]')][1]")
      .getByRole("button", { name: "Cerrar" })
      .click();
    await expect(alert).toHaveCount(0);
  });

  test("un seguro aprobado pero vencido aparece bloqueado al elegir el camión", async ({ page }) => {
    await loginAs(page, "CARRIER", { carrierId: 10 });
    await page.route("**/api/trips/1", (r) => fulfill(r, apiOk(TRIP)));
    await mockCarrier(page, [
      {
        id: 5,
        chassisPlate: "VENC111",
        type: "TOLVA",
        carrierId: 10,
        cargoInsuranceStatus: "APPROVED",
        cargoInsuranceExpiration: YESTERDAY,
      },
      {
        id: 6,
        chassisPlate: "OK222",
        type: "TOLVA",
        carrierId: 10,
        cargoInsuranceStatus: "APPROVED",
        cargoInsuranceExpiration: FAR_FUTURE,
      },
    ]);

    await openApplyModal(page);
    const truckSelect = page.locator("select").nth(1);

    const expired = truckSelect.locator("option", { hasText: "VENC111" });
    await expect(expired).toHaveText(/Seguro Carga Vencido \(Bloqueado\)/);
    await expect(expired).toBeDisabled();

    const ok = truckSelect.locator("option", { hasText: "OK222" });
    await expect(ok).not.toHaveText(/Bloqueado/);
    await expect(ok).toBeEnabled();
  });

  test("un seguro que vence hoy todavía permite postularse", async ({ page }) => {
    await loginAs(page, "CARRIER", { carrierId: 10 });
    await page.route("**/api/trips/1", (r) => fulfill(r, apiOk(TRIP)));
    const now = new Date();
    const todayLocalNoon = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12).toISOString();
    await mockCarrier(page, [
      {
        id: 7,
        chassisPlate: "HOY333",
        type: "TOLVA",
        carrierId: 10,
        cargoInsuranceStatus: "APPROVED",
        cargoInsuranceExpiration: todayLocalNoon,
      },
    ]);

    await openApplyModal(page);
    const option = page.locator("select").nth(1).locator("option", { hasText: "HOY333" });
    await expect(option).not.toHaveText(/Bloqueado/);
    await expect(option).toBeEnabled();
  });
});
