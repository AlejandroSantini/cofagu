import { test, expect } from "@playwright/test";
import { apiOk, fulfill, loginAs } from "./utils";

/**
 * "Publicar Carga" — exclusión puntual de transportistas de un grupo.
 * Pedido de backend: al tildar un grupo, traer sus transportistas y
 * mostrarlos todos marcados por defecto; destildar alguno lo manda en
 * `excludedCarriers` (array de IDs) en el payload de creación del viaje —
 * no afecta al grupo original, solo a esta publicación puntual.
 *
 * Reporte real (WhatsApp, 2026-10-03): un grupo también puede tener
 * logísticas como miembros directos (no solo transportistas) — el admin
 * quería poder destildar una logística para que no le llegue el
 * ofrecimiento, y no aparecía en el listado. Ahora las logísticas también
 * se listan (con badge), y destildar una resuelve a los IDs de todos los
 * transportistas que esa logística maneja (`managedById`).
 */
const GROUP = { id: 1, name: "General", isGeneral: true };
const GROUP_WITH_MEMBERS = {
  id: 1,
  name: "General",
  isGeneral: true,
  members: [
    { id: 10, member_type: "carrier", name: "Transporte Alfa" },
    { id: 20, member_type: "carrier", name: "Transporte Beta" },
    { id: 30, member_type: "logistics", name: "Logística Gamma" },
  ],
};

async function publishBasics(page: import("@playwright/test").Page) {
  await page.getByPlaceholder("Ej: Buenos Aires").fill("Coop Urdinarrain");
  await page.getByPlaceholder("Ej: Rosario").fill("Cañuelas");
  const fillDate = async (labelText: string, value: string) => {
    const input = page.locator("label", { hasText: labelText }).locator("xpath=following-sibling::div//input");
    await input.fill(value);
  };
  await fillDate("Fecha de Carga", "2026-09-13");
  await fillDate("Fecha de Cupo", "2026-09-14");
  const timeInputs = page.locator('input[type="time"]');
  await timeInputs.nth(0).fill("08:00");
  await timeInputs.nth(1).fill("12:00");
  await page.getByPlaceholder("Ej: Soja, Maíz").fill("Soja");
  await page.getByPlaceholder("Ej: 500000").fill("50000");
}

test.describe("Publicar Carga — exclusión de transportistas por grupo", () => {
  test("muestra a todos los transportistas Y logísticas del grupo tildado, marcados por defecto", async ({ page }) => {
    await loginAs(page, "ADMIN");
    await page.route("**/api/groups", (r) => fulfill(r, apiOk([GROUP])));
    await page.route("**/api/groups/1", (r) => fulfill(r, apiOk(GROUP_WITH_MEMBERS)));
    await page.route("**/api/trips*", (r) => fulfill(r, apiOk([])));
    await page.route("**/api/carriers", (r) => fulfill(r, apiOk([])));

    await page.goto("/loads");
    await page.getByRole("button", { name: "Publicar Carga" }).click();

    await expect(page.getByText("Transportistas y Logísticas Incluidas en este Viaje")).toBeVisible();
    const alfa = page.locator("label", { hasText: "Transporte Alfa" }).locator('input[type="checkbox"]');
    const beta = page.locator("label", { hasText: "Transporte Beta" }).locator('input[type="checkbox"]');
    const gamma = page.locator("label", { hasText: "Logística Gamma" }).locator('input[type="checkbox"]');
    await expect(alfa).toBeChecked();
    await expect(beta).toBeChecked();
    await expect(gamma).toBeChecked();
    await expect(page.locator("label", { hasText: "Logística Gamma" }).getByText("Logística", { exact: true })).toBeVisible();
  });

  test("destildar un transportista lo manda en excludedCarriers al publicar", async ({ page }) => {
    await loginAs(page, "ADMIN");
    await page.route("**/api/groups", (r) => fulfill(r, apiOk([GROUP])));
    await page.route("**/api/groups/1", (r) => fulfill(r, apiOk(GROUP_WITH_MEMBERS)));
    await page.route("**/api/carriers", (r) => fulfill(r, apiOk([])));

    let postedBody: { excludedCarriers?: number[]; targetGroups?: unknown } | null = null;
    await page.route("**/api/trips*", (route) => {
      if (route.request().method() === "POST") {
        postedBody = JSON.parse(route.request().postData() || "{}");
        return fulfill(route, apiOk({ id: 1 }));
      }
      return fulfill(route, apiOk([]));
    });

    await page.goto("/loads");
    await page.getByRole("button", { name: "Publicar Carga" }).click();
    await expect(page.getByText("Transportistas y Logísticas Incluidas en este Viaje")).toBeVisible();

    await page.locator("label", { hasText: "Transporte Beta" }).locator('input[type="checkbox"]').uncheck();

    await publishBasics(page);
    await page.getByRole("button", { name: "Publicar", exact: true }).click();

    await expect.poll(() => postedBody).not.toBeNull();
    expect(postedBody!.excludedCarriers).toEqual([20]);
  });

  test("sin destildar a nadie, excludedCarriers va vacío", async ({ page }) => {
    await loginAs(page, "ADMIN");
    await page.route("**/api/groups", (r) => fulfill(r, apiOk([GROUP])));
    await page.route("**/api/groups/1", (r) => fulfill(r, apiOk(GROUP_WITH_MEMBERS)));
    await page.route("**/api/carriers", (r) => fulfill(r, apiOk([])));

    let postedBody: { excludedCarriers?: number[] } | null = null;
    await page.route("**/api/trips*", (route) => {
      if (route.request().method() === "POST") {
        postedBody = JSON.parse(route.request().postData() || "{}");
        return fulfill(route, apiOk({ id: 1 }));
      }
      return fulfill(route, apiOk([]));
    });

    await page.goto("/loads");
    await page.getByRole("button", { name: "Publicar Carga" }).click();
    await expect(page.getByText("Transportistas y Logísticas Incluidas en este Viaje")).toBeVisible();

    await publishBasics(page);
    await page.getByRole("button", { name: "Publicar", exact: true }).click();

    await expect.poll(() => postedBody).not.toBeNull();
    expect(postedBody!.excludedCarriers).toEqual([]);
  });

  test("destildar una logística excluye a TODOS los transportistas que maneja", async ({ page }) => {
    await loginAs(page, "ADMIN");
    await page.route("**/api/groups", (r) => fulfill(r, apiOk([GROUP])));
    await page.route("**/api/groups/1", (r) => fulfill(r, apiOk(GROUP_WITH_MEMBERS)));
    // Logística Gamma (id 30) maneja los transportistas 40 y 41; el resto no tiene logística.
    await page.route("**/api/carriers", (r) =>
      fulfill(
        r,
        apiOk([
          { id: 10, name: "Transporte Alfa", managedById: null },
          { id: 20, name: "Transporte Beta", managedById: null },
          { id: 40, name: "Cliente de Gamma 1", managedById: 30 },
          { id: 41, name: "Cliente de Gamma 2", managedById: 30 },
        ]),
      ),
    );

    let postedBody: { excludedCarriers?: number[] } | null = null;
    await page.route("**/api/trips*", (route) => {
      if (route.request().method() === "POST") {
        postedBody = JSON.parse(route.request().postData() || "{}");
        return fulfill(route, apiOk({ id: 1 }));
      }
      return fulfill(route, apiOk([]));
    });

    await page.goto("/loads");
    await page.getByRole("button", { name: "Publicar Carga" }).click();
    await expect(page.getByText("Transportistas y Logísticas Incluidas en este Viaje")).toBeVisible();

    const gamma = page.locator("label", { hasText: "Logística Gamma" }).locator('input[type="checkbox"]');
    await expect(gamma).toBeEnabled();
    await gamma.uncheck();

    await publishBasics(page);
    await page.getByRole("button", { name: "Publicar", exact: true }).click();

    await expect.poll(() => postedBody).not.toBeNull();
    expect(postedBody!.excludedCarriers).toEqual(expect.arrayContaining([40, 41]));
    expect(postedBody!.excludedCarriers).toHaveLength(2);
  });

  /**
   * Reporte 2026-12-15: un productor dejó de recibir los viajes. Al publicar
   * se destildaba una logística, eso excluía a sus ~20 transportistas, pero
   * en el listado seguían apareciendo tildados y nadie lo notaba. Ahora el
   * listado y el resumen muestran a quién se deja afuera de verdad.
   */
  const GROUP_WITH_MANAGED_MEMBER = {
    ...GROUP_WITH_MEMBERS,
    members: [
      ...GROUP_WITH_MEMBERS.members,
      // Cliente de Gamma 1 también es miembro directo del grupo.
      { id: 40, member_type: "carrier", name: "Cliente de Gamma 1" },
    ],
  };
  const CARRIERS_WITH_GAMMA = [
    { id: 10, name: "Transporte Alfa", managedById: null },
    { id: 20, name: "Transporte Beta", managedById: null },
    { id: 40, name: "Cliente de Gamma 1", managedById: 30 },
    { id: 41, name: "Cliente de Gamma 2", managedById: 30 },
  ];

  async function openWithGamma(page: import("@playwright/test").Page) {
    await loginAs(page, "ADMIN");
    await page.route("**/api/groups", (r) => fulfill(r, apiOk([GROUP])));
    await page.route("**/api/groups/1", (r) => fulfill(r, apiOk(GROUP_WITH_MANAGED_MEMBER)));
    await page.route("**/api/carriers", (r) => fulfill(r, apiOk(CARRIERS_WITH_GAMMA)));
    const posted: { excludedCarriers?: number[] }[] = [];
    await page.route("**/api/trips*", (route) => {
      if (route.request().method() === "POST") {
        posted.push(JSON.parse(route.request().postData() || "{}"));
        return fulfill(route, apiOk({ id: 1 }));
      }
      return fulfill(route, apiOk([]));
    });
    await page.goto("/loads");
    await page.getByRole("button", { name: "Publicar Carga" }).click();
    await expect(page.getByText("Transportistas y Logísticas Incluidas en este Viaje")).toBeVisible();
    return posted;
  }

  test("sin excluidos, el resumen dice que todos reciben el viaje", async ({ page }) => {
    await openWithGamma(page);
    await expect(page.getByTestId("excluded-carriers-summary")).toHaveText(
      "Todos los transportistas de los grupos tildados reciben este viaje.",
    );
  });

  test("destildar una logística muestra destildados a sus transportistas y el resumen con nombres", async ({ page }) => {
    await openWithGamma(page);
    const gamma = page.locator("label", { hasText: /^Logística Gamma/ }).locator('input[type="checkbox"]');
    await expect(gamma).toBeEnabled();
    await gamma.uncheck();

    const clientLabel = page.locator("label", { hasText: "Cliente de Gamma 1" });
    await expect(clientLabel.locator('input[type="checkbox"]')).not.toBeChecked();
    await expect(clientLabel.getByText("Afuera junto con Logística Gamma")).toBeVisible();

    const summary = page.getByTestId("excluded-carriers-summary");
    await expect(summary).toContainText("2 transportistas quedan afuera de este viaje");
    // Incluye al que no figura suelto en el listado.
    await expect(summary).toContainText("Cliente de Gamma 1, Cliente de Gamma 2");
    // Los demás siguen tildados y no figuran en el resumen.
    await expect(page.locator("label", { hasText: "Transporte Alfa" }).locator('input[type="checkbox"]')).toBeChecked();
    await expect(summary).not.toContainText("Transporte Alfa");
  });

  test("volver a tildar a un transportista de esa logística lo deja incluido", async ({ page }) => {
    const posted = await openWithGamma(page);
    await page.locator("label", { hasText: /^Logística Gamma/ }).locator('input[type="checkbox"]').uncheck();

    const client = page.locator("label", { hasText: "Cliente de Gamma 1" }).locator('input[type="checkbox"]');
    await client.check();
    await expect(client).toBeChecked();
    await expect(page.getByText("Afuera junto con Logística Gamma")).toHaveCount(0);
    await expect(page.getByTestId("excluded-carriers-summary")).toContainText("1 transportista queda afuera de este viaje");

    await publishBasics(page);
    await page.getByRole("button", { name: "Publicar", exact: true }).click();
    await expect.poll(() => posted.length).toBe(1);
    expect(posted[0].excludedCarriers).toEqual([41]);
  });

  test("retildar la logística vuelve a incluir a todos sus transportistas", async ({ page }) => {
    const posted = await openWithGamma(page);
    const gamma = page.locator("label", { hasText: /^Logística Gamma/ }).locator('input[type="checkbox"]');
    await gamma.uncheck();
    await gamma.check();

    await expect(page.locator("label", { hasText: "Cliente de Gamma 1" }).locator('input[type="checkbox"]')).toBeChecked();
    await expect(page.getByTestId("excluded-carriers-summary")).toHaveText(
      "Todos los transportistas de los grupos tildados reciben este viaje.",
    );

    await publishBasics(page);
    await page.getByRole("button", { name: "Publicar", exact: true }).click();
    await expect.poll(() => posted.length).toBe(1);
    expect(posted[0].excludedCarriers).toEqual([]);
  });

  /**
   * Reporte 2026-12-22 (Tano, captura por WhatsApp): destildó una logística y
   * el resumen seguía diciendo "Todos los transportistas … reciben este
   * viaje". Era una logística sin ningún transportista a cargo en el padrón
   * (ningún carrier con su managedById), así que no excluía a nadie — pero
   * la pantalla no lo explicaba y parecía que destildar no hacía nada.
   */
  test("destildar una logística sin transportistas a cargo lo explica en el resumen", async ({ page }) => {
    await loginAs(page, "ADMIN");
    await page.route("**/api/groups", (r) => fulfill(r, apiOk([GROUP])));
    await page.route("**/api/groups/1", (r) =>
      fulfill(r, apiOk({ ...GROUP_WITH_MEMBERS, members: [...GROUP_WITH_MEMBERS.members, { id: 31, member_type: "logistics", name: "Logística Vacía" }] })),
    );
    await page.route("**/api/carriers", (r) => fulfill(r, apiOk(CARRIERS_WITH_GAMMA)));
    const posted: { excludedCarriers?: number[] }[] = [];
    await page.route("**/api/trips*", (route) => {
      if (route.request().method() === "POST") {
        posted.push(JSON.parse(route.request().postData() || "{}"));
        return fulfill(route, apiOk({ id: 1 }));
      }
      return fulfill(route, apiOk([]));
    });
    await page.goto("/loads");
    await page.getByRole("button", { name: "Publicar Carga" }).click();

    const emptyRow = page.locator("label", { hasText: /^Logística Vacía/ });
    const gammaRow = page.locator("label", { hasText: /^Logística Gamma/ });
    // Cada logística dice cuántos transportistas tiene a cargo.
    await expect(emptyRow.getByText("Sin transportistas a cargo")).toBeVisible();
    await expect(gammaRow.getByText("2 transportistas a cargo")).toBeVisible();

    await emptyRow.locator('input[type="checkbox"]').uncheck();
    const summary = page.getByTestId("excluded-carriers-summary");
    await expect(summary).toContainText("Ningún transportista queda afuera de este viaje");
    await expect(summary).toContainText("Destildaste a Logística Vacía, pero no tiene transportistas a cargo en el sistema");
    await expect(summary).not.toContainText("Todos los transportistas");

    // Junto con una logística que sí tiene transportistas: los dos avisos.
    await gammaRow.locator('input[type="checkbox"]').uncheck();
    await expect(summary).toContainText("2 transportistas quedan afuera de este viaje");
    await expect(summary).toContainText("Destildaste a Logística Vacía");

    // Retildarla vuelve al estado normal.
    await gammaRow.locator('input[type="checkbox"]').check();
    await emptyRow.locator('input[type="checkbox"]').check();
    await expect(summary).toHaveText("Todos los transportistas de los grupos tildados reciben este viaje.");

    await publishBasics(page);
    await page.getByRole("button", { name: "Publicar", exact: true }).click();
    await expect.poll(() => posted.length).toBe(1);
    expect(posted[0].excludedCarriers).toEqual([]);
  });

  /**
   * Backend 2026-12-23: cuando una logística da de alta un CUIT que ya
   * existía, el vínculo queda en `logisticsManagers` (N:M) y `managedById`
   * sigue apuntando a la logística creadora. Destildar una logística tiene
   * que dejar afuera también a esos transportistas.
   */
  test("destildar una logística incluye a los vinculados por logisticsManagers", async ({ page }) => {
    await loginAs(page, "ADMIN");
    await page.route("**/api/groups", (r) => fulfill(r, apiOk([GROUP])));
    await page.route("**/api/groups/1", (r) => fulfill(r, apiOk(GROUP_WITH_MEMBERS)));
    await page.route("**/api/carriers", (r) =>
      fulfill(r, apiOk([
        { id: 10, name: "Transporte Alfa", managedById: null, logisticsManagers: [] },
        // Creado por Gamma (30) y también vinculado a ella: no se cuenta dos veces.
        { id: 40, name: "Propio de Gamma", managedById: 30, logisticsManagers: [{ id: 30, name: "Logística Gamma" }] },
        // Creado por otra logística (99), vinculado después a Gamma.
        { id: 50, name: "Vinculado a Gamma", managedById: 99, logisticsManagers: [{ id: 30, name: "Logística Gamma" }] },
        // De otra logística, sin relación con Gamma.
        { id: 60, name: "De Otra Logística", managedById: 99, logisticsManagers: [] },
      ])),
    );
    const posted: { excludedCarriers?: number[] }[] = [];
    await page.route("**/api/trips*", (route) => {
      if (route.request().method() === "POST") {
        posted.push(JSON.parse(route.request().postData() || "{}"));
        return fulfill(route, apiOk({ id: 1 }));
      }
      return fulfill(route, apiOk([]));
    });
    await page.goto("/loads");
    await page.getByRole("button", { name: "Publicar Carga" }).click();

    const gammaRow = page.locator("label", { hasText: /^Logística Gamma/ });
    await expect(gammaRow.getByText("2 transportistas a cargo")).toBeVisible();
    await gammaRow.locator('input[type="checkbox"]').uncheck();

    const summary = page.getByTestId("excluded-carriers-summary");
    await expect(summary).toContainText("2 transportistas quedan afuera de este viaje");
    await expect(summary).toContainText("Propio de Gamma, Vinculado a Gamma");
    await expect(summary).not.toContainText("De Otra Logística");

    await publishBasics(page);
    await page.getByRole("button", { name: "Publicar", exact: true }).click();
    await expect.poll(() => posted.length).toBe(1);
    expect([...(posted[0].excludedCarriers || [])].sort()).toEqual([40, 50]);
  });
});
