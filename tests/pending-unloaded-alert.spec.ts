import { test, expect, type Page } from "@playwright/test";
import { apiOk, fulfill, loginAs } from "./utils";

/**
 * Aviso de kilos de descarga pendientes (backend 2026-11-26:
 * GET /loads/pending-unloaded). Muchos transportistas/logísticas terminan el
 * viaje y no cargan los kilos de descarga: la carga queda IN_PROGRESS/DELAYED
 * y el camión y el chofer siguen ocupados, sin poder postularse de nuevo.
 *
 * - Modal al abrir la app (una vez por sesión) + cartel en Panel / Cargas.
 * - Cargar los kilos ahí mismo → POST al endpoint que indica backend
 *   (`actionEndpoint`: simple / combo tramo 1 / combo tramo 2) y refresca.
 */
const PENDING_LOAD = {
  id: 150,
  loadId: 150,
  tripId: 40,
  status: "IN_PROGRESS",
  statusLabel: "En curso",
  isCombo: false,
  currentLeg: 1,
  comboStage: null,
  origin: "Urdinarrain",
  destination: "Rosario",
  cereal: "Soja",
  ctg: "123456789012",
  leg2Remito: null,
  loadedWeight: 30000,
  unloadedWeight: null,
  daysSinceDeparture: 2,
  truck: { id: 12, plate: "AA123BB", chassisPlate: "AA123BB", trailerPlate: "CC456DD", type: "BATEA" },
  driver: { id: 8, name: "Carlos Gomez" },
  carrier: { id: 5, name: "Transporte El Sol" },
  actionEndpoint: "/api/loads/150/completion-data",
  link: "/loads?type=trip&id=40&loadId=150",
};

const alertWith = (loads: unknown[]) => ({
  hasPendingUnloadedLoads: loads.length > 0,
  count: loads.length,
  alertTitle: loads.length ? "⚠️ Kilos de descarga pendientes" : null,
  alertMessage: loads.length
    ? `Tenés ${loads.length} viaje en curso sin cargar los kilos de descarga (AA123BB). Recordá registrarlos para liberar el camión y el chofer y poder postularte a nuevos viajes.`
    : null,
  loads,
});

async function mockHome(page: Page, pending: { loads: unknown[] }) {
  await page.route("**/api/loads/pending-unloaded*", (r) => fulfill(r, apiOk(alertWith(pending.loads))));
  await page.route("**/api/loads", (r) => fulfill(r, apiOk([])));
  await page.route("**/api/trips*", (r) => fulfill(r, apiOk([])));
  await page.route("**/api/trucks*", (r) => fulfill(r, apiOk([])));
}

test.describe("Kilos de descarga pendientes", () => {
  test("CARRIER: al abrir la app ve el modal y carga los kilos desde ahí", async ({ page }) => {
    await loginAs(page, "CARRIER");
    const pending = { loads: [PENDING_LOAD] as unknown[] };
    await mockHome(page, pending);
    let posted: { url: string; body: Record<string, unknown> } | null = null;
    await page.route("**/api/loads/150/completion-data", (r) => {
      posted = { url: r.request().url(), body: JSON.parse(r.request().postData() || "{}") };
      pending.loads = []; // backend ya no la devuelve como pendiente
      return fulfill(r, apiOk({}));
    });

    await page.goto("/");

    const modal = page.getByRole("heading", { name: "Kilos de descarga pendientes" }).first();
    await expect(modal).toBeVisible();
    const card = page.getByTestId("pending-unloaded-card").last();
    await expect(card).toContainText("AA123BB");
    await expect(card).toContainText("Carlos Gomez");
    await expect(card).toContainText("Urdinarrain → Rosario");
    await expect(card).toContainText("CTG 123456789012");
    await expect(card).toContainText("Hace 2 días");

    await card.getByLabel("Kilos descargados AA123BB").fill("29850");
    await card.getByRole("button", { name: "Cargar kilos" }).click();

    await expect.poll(() => posted).not.toBeNull();
    expect(posted!.body.unloadedWeight).toBe(29850);
    await expect(page.getByText(/Kilos de descarga de AA123BB cargados/)).toBeVisible();
    await expect(page.getByTestId("pending-unloaded-card")).toHaveCount(0);
    await expect(page.getByTestId("pending-unloaded-banner")).toHaveCount(0);
  });

  test("el modal sale una sola vez por sesión, pero el cartel del Panel queda", async ({ page }) => {
    await loginAs(page, "CARRIER");
    await mockHome(page, { loads: [PENDING_LOAD] });

    await page.goto("/");
    await expect(page.getByRole("button", { name: "Más tarde" })).toBeVisible();
    await page.getByRole("button", { name: "Más tarde" }).click();
    await expect(page.getByRole("button", { name: "Más tarde" })).toHaveCount(0);
    await expect(page.getByTestId("pending-unloaded-banner")).toBeVisible();

    await page.reload();
    await expect(page.getByTestId("pending-unloaded-banner")).toBeVisible();
    await expect(page.getByRole("button", { name: "Más tarde" })).toHaveCount(0);
  });

  test("combo tramo 2: manda los kilos a /combo/complete y muestra el remito", async ({ page }) => {
    await loginAs(page, "LOGISTICS");
    const combo = {
      ...PENDING_LOAD,
      isCombo: true,
      currentLeg: 2,
      leg2Remito: "R-0001",
      actionEndpoint: "/api/loads/150/combo/complete",
    };
    await mockHome(page, { loads: [combo] });
    let comboBody: Record<string, unknown> | null = null;
    await page.route("**/api/loads/150/combo/complete", (r) => {
      comboBody = JSON.parse(r.request().postData() || "{}");
      return fulfill(r, apiOk({}));
    });

    await page.goto("/");
    const card = page.getByTestId("pending-unloaded-card").last();
    await expect(card).toContainText("Remito R-0001");
    await expect(card).toContainText("Tramo 2");
    // LOGISTICS ve de qué transportista es
    await expect(card).toContainText("Transporte El Sol");

    await card.getByLabel("Kilos descargados AA123BB").fill("30420");
    await card.getByRole("button", { name: "Cargar kilos" }).click();
    await expect.poll(() => comboBody).toEqual({ unloadedWeight: 30420 });
  });

  test("'Ir al viaje' lleva al detalle del viaje", async ({ page }) => {
    await loginAs(page, "CARRIER");
    await mockHome(page, { loads: [PENDING_LOAD] });

    await page.goto("/");
    await page.getByTestId("pending-unloaded-card").last().getByRole("button", { name: "Ir al viaje" }).click();
    await expect(page).toHaveURL(/\/loads\/40\?type=trip/);
  });

  test("sin pendientes no hay modal ni cartel; ADMIN no lo ve", async ({ page }) => {
    await loginAs(page, "CARRIER");
    await mockHome(page, { loads: [] });
    await page.goto("/");
    await expect(page.getByText("Panel de Control").first()).toBeVisible();
    await expect(page.getByTestId("pending-unloaded-banner")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Más tarde" })).toHaveCount(0);
  });

  test("ADMIN no recibe el aviso aunque el endpoint tenga pendientes", async ({ page }) => {
    await loginAs(page, "ADMIN");
    let called = false;
    await page.route("**/api/loads/pending-unloaded*", (r) => {
      called = true;
      return fulfill(r, apiOk(alertWith([PENDING_LOAD])));
    });
    await page.route("**/api/loads", (r) => fulfill(r, apiOk([])));
    await page.route("**/api/trips*", (r) => fulfill(r, apiOk([])));

    await page.goto("/");
    await expect(page.getByText("Panel de Control").first()).toBeVisible();
    await expect(page.getByTestId("pending-unloaded-banner")).toHaveCount(0);
    expect(called).toBe(false);
  });
});
