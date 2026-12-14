import { test, expect, type Page } from "@playwright/test";
import { apiOk, fulfill, loginAs } from "./utils";

/**
 * Zoom paulatino en las fotos de pólizas ("Auditoría de Seguros" y
 * "Camiones"). Antes, tocar la imagen saltaba de golpe de "ajustada" a
 * tamaño original (quejas: "hace zoom de 0 a 500"). Ahora el zoom es
 * gradual, estilo WhatsApp: pellizco con dos dedos, rueda del mouse, doble
 * toque y botones +/−. El zoom nativo está deshabilitado en toda la app
 * (viewport user-scalable=no), por eso lo maneja `ZoomableImage`.
 */
// Imagen SVG de 800x600 para que el visor tenga superficie donde pellizcar.
const BIG_IMAGE =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' width='800' height='600'><rect width='800' height='600' fill='#597231'/></svg>",
  );

const TRUCKS = [
  {
    id: 1,
    chassisPlate: "AAA123",
    type: "ACOPLADO",
    capacity: 30000,
    carrierId: 10,
    carrier: { id: 10, name: "Ledria" },
    cargoInsurancePhotoUrl: BIG_IMAGE,
    cargoInsuranceExpiration: "2026-12-29",
    cargoInsuranceStatus: "APPROVED",
  },
];

async function openDocument(page: Page) {
  await loginAs(page, "ADMIN");
  await page.route("**/api/trucks*", (r) => fulfill(r, apiOk(TRUCKS)));
  await page.route("**/api/carriers*", (r) => fulfill(r, apiOk([])));
  await page.goto("/documents");
  await page.getByRole("button", { name: "Ver Documento" }).click();
  await expect(page.getByAltText("Documento")).toBeVisible();
}

const scaleOf = async (page: Page) =>
  Number(await page.getByTestId("zoomable-image").getAttribute("data-scale"));

/** Simula un pellizco de dos dedos con PointerEvents (como en un celular). */
async function pinch(page: Page, fromGap: number, toGap: number) {
  await page.getByTestId("zoomable-image").evaluate(
    (el, { fromGap, toGap }) => {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const fire = (type: string, id: number, x: number) =>
        el.dispatchEvent(
          new PointerEvent(type, {
            pointerId: id,
            pointerType: "touch",
            clientX: x,
            clientY: cy,
            bubbles: true,
            isPrimary: id === 1,
          }),
        );
      fire("pointerdown", 1, cx - fromGap / 2);
      fire("pointerdown", 2, cx + fromGap / 2);
      const steps = 10;
      for (let i = 1; i <= steps; i++) {
        const gap = fromGap + ((toGap - fromGap) * i) / steps;
        fire("pointermove", 1, cx - gap / 2);
        fire("pointermove", 2, cx + gap / 2);
      }
      fire("pointerup", 1, cx - toGap / 2);
      fire("pointerup", 2, cx + toGap / 2);
    },
    { fromGap, toGap },
  );
}

test.describe("Auditoría de Seguros — zoom paulatino en el documento", () => {
  test("arranca ajustado al 100%, sin el salto brusco de antes", async ({ page }) => {
    await openDocument(page);
    await expect(page.getByTestId("zoom-percent")).toHaveText("100%");
    await expect(page.getByText(/Pellizcá con dos dedos/)).toBeVisible();
    // Un toque simple ya no agranda de golpe.
    await page.getByTestId("zoomable-image").click();
    await page.waitForTimeout(400);
    expect(await scaleOf(page)).toBe(1);
  });

  test("pellizcar con dos dedos agranda en proporción a los dedos", async ({ page }) => {
    await openDocument(page);
    await pinch(page, 100, 150);
    // Dedos 1.5x más separados → 150%, no un salto al máximo.
    expect(await scaleOf(page)).toBeCloseTo(1.5, 1);
    await expect(page.getByTestId("zoom-percent")).toHaveText("150%");

    // Pellizcar hacia adentro vuelve a achicar, sin pasar del 100%.
    await pinch(page, 150, 50);
    expect(await scaleOf(page)).toBe(1);
  });

  test("la rueda del mouse hace zoom de a poco", async ({ page }) => {
    await openDocument(page);
    await page.getByTestId("zoomable-image").hover();
    await page.mouse.wheel(0, -100);
    await expect.poll(() => scaleOf(page)).toBeGreaterThan(1);
    const afterOne = await scaleOf(page);
    expect(afterOne).toBeLessThan(1.3);

    await page.mouse.wheel(0, -100);
    await expect.poll(() => scaleOf(page)).toBeGreaterThan(afterOne);
  });

  test("botones +/− en pasos chicos, restablecer y tope de 500%", async ({ page }) => {
    await openDocument(page);
    await page.getByRole("button", { name: "Acercar" }).click();
    await expect(page.getByTestId("zoom-percent")).toHaveText("125%");
    await page.getByRole("button", { name: "Acercar" }).click();
    await expect(page.getByTestId("zoom-percent")).toHaveText("156%");
    await page.getByRole("button", { name: "Alejar" }).click();
    await expect(page.getByTestId("zoom-percent")).toHaveText("125%");
    await page.getByRole("button", { name: "Restablecer zoom" }).click();
    await expect(page.getByTestId("zoom-percent")).toHaveText("100%");
    await expect(page.getByRole("button", { name: "Alejar" })).toBeDisabled();

    for (let i = 0; i < 10; i++) {
      const plus = page.getByRole("button", { name: "Acercar" });
      if (await plus.isDisabled()) break;
      await plus.click();
    }
    await expect(page.getByTestId("zoom-percent")).toHaveText("500%");
  });

  test("doble click acerca y otro doble click vuelve al 100%", async ({ page }) => {
    await openDocument(page);
    await page.getByTestId("zoomable-image").dblclick();
    await expect(page.getByTestId("zoom-percent")).toHaveText("250%");
    await page.getByTestId("zoomable-image").dblclick();
    await expect(page.getByTestId("zoom-percent")).toHaveText("100%");
  });

  test("cerrar el modal resetea el zoom para la próxima vez", async ({ page }) => {
    await openDocument(page);
    await page.getByRole("button", { name: "Acercar" }).click();
    await expect(page.getByTestId("zoom-percent")).toHaveText("125%");

    await page.getByRole("button", { name: "Cerrar", exact: true }).click();
    await page.getByRole("button", { name: "Ver Documento" }).click();

    await expect(page.getByTestId("zoom-percent")).toHaveText("100%");
  });
});

test.describe("Camiones — zoom paulatino en la foto de la póliza", () => {
  test("la foto de la póliza de carga se puede agrandar de a poco", async ({ page }) => {
    await loginAs(page, "ADMIN");
    await page.route("**/api/trucks*", (r) => fulfill(r, apiOk(TRUCKS)));
    await page.route("**/api/carriers*", (r) => fulfill(r, apiOk([])));

    await page.goto("/trucks");
    await page.getByRole("button", { name: "Foto Póliza Carga" }).first().click();

    await expect(page.getByAltText("Foto Póliza Carga")).toBeVisible();
    await pinch(page, 100, 130);
    expect(await scaleOf(page)).toBeCloseTo(1.3, 1);
  });
});
