import { test, expect, type Page } from "@playwright/test";
import { apiError, apiOk, fulfill, loginAs, type Role } from "./utils";

/**
 * Orden de carga (GET /loads/:id/loading-order): en cada camión asignado,
 * "Copiar orden de carga" copia el `text` que arma el backend y "Enviar por
 * WhatsApp" lo abre en wa.me. Se pide por loadId cuando se conoce (el
 * backend también acepta applicationId).
 */
test.use({ permissions: ["clipboard-read", "clipboard-write"] });

const ORDER_TEXT =
  "INTERMEDIARIO: FIOROTTO ADRIÁN\nCUIT: 23.24118247.9\nTRANSPORTE: Schaaf Nelson\nCUIT transporte: 20-23874870-5\nCamión: HKC 417\nAcoplado: KGL 313\nChofer: Schierloh Sergio\nCuit: 20.29795373.8";

const ORDER = {
  loadId: 300,
  hasLogistics: true,
  logistics: { name: "FIOROTTO ADRIÁN", cuit: "23.24118247.9" },
  carrier: { name: "Schaaf Nelson", cuit: "20-23874870-5" },
  driver: { name: "Schierloh Sergio", cuit: "20.29795373.8" },
  truck: { chassisPlate: "HKC 417", trailerPlate: "KGL 313" },
  text: ORDER_TEXT,
};

const trip = (appStatus: "ACCEPTED" | "PENDING") => ({
  id: 1,
  status: appStatus === "ACCEPTED" ? "ASSIGNED" : "ACTIVE",
  origin: "Coop Urdinarrain",
  destination: "Rosario",
  maxTrucks: 2,
  applications: [
    {
      id: 200,
      status: appStatus,
      logisticsId: 7,
      carrierId: 10,
      driverId: 1,
      truckId: 5,
      carrier: { id: 10, name: "Schaaf Nelson" },
      driver: { id: 1, name: "Schierloh Sergio" },
      truck: { id: 5, chassisPlate: "HKC 417" },
    },
  ],
  loads:
    appStatus === "ACCEPTED"
      ? [{ id: 300, status: "ASSIGNED", carrierId: 10, truckId: 5, ctg: null }]
      : [],
});

async function openTrip(page: Page, role: Role, appStatus: "ACCEPTED" | "PENDING" = "ACCEPTED") {
  const orderRequests: string[] = [];
  await loginAs(page, role);
  await page.route("**/api/carriers*", (r) => fulfill(r, apiOk([])));
  await page.route("**/api/trips/1", (r) => fulfill(r, apiOk(trip(appStatus))));
  await page.route("**/api/loads/*/loading-order", (r) => {
    orderRequests.push(new URL(r.request().url()).pathname);
    return fulfill(r, apiOk(ORDER));
  });
  await page.goto("/loads/1?type=trip");
  return orderRequests;
}

test.describe("Orden de carga", () => {
  test("logística: copia la orden de carga del camión asignado (pedida por loadId)", async ({ page }) => {
    const requests = await openTrip(page, "LOGISTICS");

    await page.getByRole("button", { name: "Copiar orden de carga" }).click();

    await expect(page.getByText("Orden de carga copiada")).toBeVisible();
    expect(requests).toEqual(["/api/loads/300/loading-order"]);
    const clipboard = await page.evaluate(() => navigator.clipboard.readText());
    expect(clipboard).toBe(ORDER_TEXT);
  });

  test("admin: en la postulación aceptada abre WhatsApp con el texto de la orden", async ({ page }) => {
    await page.context().route("https://wa.me/**", (r) =>
      r.fulfill({ status: 200, contentType: "text/html", body: "<html></html>" }),
    );
    await openTrip(page, "ADMIN");

    const popupPromise = page.waitForEvent("popup");
    await page.getByRole("button", { name: "Enviar por WhatsApp" }).click();
    const popup = await popupPromise;

    await expect
      .poll(() => popup.url())
      .toBe(`https://wa.me/?text=${encodeURIComponent(ORDER_TEXT)}`);
  });

  test("si el backend falla, muestra el error y no copia nada", async ({ page }) => {
    await loginAs(page, "LOGISTICS");
    await page.route("**/api/carriers*", (r) => fulfill(r, apiOk([])));
    await page.route("**/api/trips/1", (r) => fulfill(r, apiOk(trip("ACCEPTED"))));
    await page.route("**/api/loads/*/loading-order", (r) =>
      fulfill(r, apiError("Carga no encontrada"), 404),
    );
    await page.goto("/loads/1?type=trip");
    await page.evaluate(() => navigator.clipboard.writeText("sin cambios"));

    await page.getByRole("button", { name: "Copiar orden de carga" }).click();

    await expect(page.getByText("Carga no encontrada")).toBeVisible();
    await expect(page.getByText("Orden de carga copiada")).toHaveCount(0);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("sin cambios");
  });

  test("una postulación pendiente todavía no tiene orden de carga", async ({ page }) => {
    await openTrip(page, "ADMIN", "PENDING");

    await expect(page.getByText("Schaaf Nelson").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Copiar orden de carga" })).toHaveCount(0);
  });

  test("admin: en una carga suelta (?type=load) la pide por el id de la carga", async ({ page }) => {
    const requests: string[] = [];
    await loginAs(page, "ADMIN");
    await page.route("**/api/carriers*", (r) => fulfill(r, apiOk([])));
    await page.route("**/api/loads/300", (r) =>
      fulfill(
        r,
        apiOk({
          id: 300,
          tripId: 1,
          status: "ASSIGNED",
          origin: "Coop Urdinarrain",
          destination: "Rosario",
          carrier: { id: 10, name: "Schaaf Nelson" },
          driver: { id: 1, name: "Schierloh Sergio", cuit: "20.29795373.8" },
          truck: { id: 5, chassisPlate: "HKC 417" },
          logisticsId: 7,
          logistics: { id: 7, name: "FIOROTTO ADRIÁN", cuit: "23.24118247.9" },
        }),
      ),
    );
    await page.route("**/api/loads/*/loading-order", (r) => {
      requests.push(new URL(r.request().url()).pathname);
      return fulfill(r, apiOk(ORDER));
    });
    await page.goto("/loads/300?type=load");

    await page.getByRole("button", { name: "Copiar orden de carga" }).click();

    await expect(page.getByText("Orden de carga copiada")).toBeVisible();
    expect(requests).toEqual(["/api/loads/300/loading-order"]);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(ORDER_TEXT);
  });
});
