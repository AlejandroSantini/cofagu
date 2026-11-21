import { test, expect } from "@playwright/test";
import { apiOk, fulfill, loginAs } from "./utils";

/**
 * Pedido (2026-11-20): en "Cargas y Viajes" → "En Curso" el admin
 * necesita saber de dónde viene cada camión y, si lo postuló una
 * logística, cuál. Lo mismo en el detalle.
 *
 * GET /loads/scale/loads/search (la grilla de admin/balanza) trae
 * `logisticsName` por fila y `?search=` también busca por logística
 * (backend, confirmado contra producción 2026-11-20).
 *
 * En el detalle (`?type=load`, que es a donde lleva la fila), el admin veía
 * "Esperando postulaciones..." en vez del camión: la tarjeta con la
 * insignia "Postulado por Logística" solo se mostraba para balanza.
 */
const SCALE_ROWS = [
  {
    id: 1305,
    plate: "AG7153Y",
    carrierName: "MECANICA SACK SRL",
    driverName: "VILLA JAVIER",
    cereal: "Trigo",
    origin: "Coop Urdinarrain",
    destination: "Crushing",
    status: "IN_PROGRESS",
    ctg: null,
    loadedWeight: null,
    unloadedWeight: null,
  },
  {
    id: 1310,
    plate: "AB123CD",
    carrierName: "Transporte Directo",
    driverName: "Juan Perez",
    cereal: "Soja",
    origin: "Coop Urdinarrain",
    destination: "Rosario",
    status: "IN_PROGRESS",
    ctg: null,
    loadedWeight: null,
    unloadedWeight: null,
  },
];

test.describe("Logística de origen del camión — En Curso y detalle", () => {
  test("ADMIN ve la columna 'Logística' en En Curso (logisticsName de la búsqueda de balanza)", async ({ page }) => {
    await loginAs(page, "ADMIN");
    await page.route("**/api/trips*", (r) => fulfill(r, apiOk([])));
    await page.route("**/api/loads/scale/loads/search*", (r) =>
      fulfill(r, apiOk([
        { ...SCALE_ROWS[0], logisticsName: "Fiorotto Adrian" },
        { ...SCALE_ROWS[1], logisticsName: null },
      ])),
    );
    await page.route(/\/api\/loads\?/, (r) => fulfill(r, apiOk([])));

    await page.goto("/loads");
    await page.getByRole("button", { name: "En Curso" }).click();

    await expect(page.getByRole("columnheader", { name: "Logística" })).toBeVisible();
    await expect(page.getByRole("row", { name: /MECANICA SACK SRL/ }).getByText("Fiorotto Adrian")).toBeVisible();
    await expect(page.getByRole("row", { name: /Transporte Directo/ }).getByText("Directo", { exact: true })).toBeVisible();
  });

  test("también en Completadas (antes sin dato) y el buscador manda el nombre de la logística", async ({ page }) => {
    await loginAs(page, "ADMIN");
    await page.route("**/api/trips*", (r) => fulfill(r, apiOk([])));
    const searches: (string | null)[] = [];
    await page.route("**/api/loads/scale/loads/search*", (r) => {
      searches.push(new URL(r.request().url()).searchParams.get("search"));
      return fulfill(r, apiOk([{ ...SCALE_ROWS[0], status: "COMPLETED", logisticsName: "Fiorotto Adrian" }]));
    });
    await page.route(/\/api\/loads\?/, (r) => fulfill(r, apiOk([])));

    await page.goto("/loads");
    await page.getByRole("button", { name: "Completadas" }).click();
    await expect(page.getByRole("row", { name: /MECANICA SACK SRL/ }).getByText("Fiorotto Adrian")).toBeVisible();

    await page.getByPlaceholder("Buscar por transportista, logística, patente o chofer...").fill("Fiorotto");
    await expect.poll(() => searches).toContain("Fiorotto");
  });

  test("ADMIN en el detalle de la carga ve el camión con 'Postulado por Logística'", async ({ page }) => {
    await loginAs(page, "ADMIN");
    await page.route("**/api/loads/1305", (r) =>
      fulfill(
        r,
        apiOk({
          id: 1305,
          tripId: 569,
          status: "IN_PROGRESS",
          origin: "Coop Urdinarrain",
          destination: "Crushing",
          cereal: "Trigo",
          carrierId: 66,
          carrier: { id: 66, name: "MECANICA SACK SRL" },
          driver: { name: "VILLA JAVIER" },
          truck: { chassisPlate: "AG7153Y" },
          logisticsId: 58,
          logistics: { id: 58, name: "Fiorotto Adrian" },
        }),
      ),
    );

    await page.goto("/loads/1305?type=load");

    await expect(page.getByText(/Postulado por Logística: Fiorotto Adrian/)).toBeVisible();
    await expect(page.getByText("Esperando postulaciones de transportistas...")).toHaveCount(0);
  });
});
