import { test, expect } from "@playwright/test";
import { apiError, apiOk, fulfill, loginAs } from "./utils";

/**
 * "Restablecer clave" del admin — POST /users/:id/reset-password { password }.
 *
 * Origen: un admin avisó por audio que varios usuarios no podían recuperar la
 * clave (el token va por WhatsApp y a muchos no les llega) y que la única
 * salida era borrar el usuario y crearlo de nuevo. El backend sumó este
 * endpoint (solo ADMIN, deja `mustChangePassword: true`).
 *
 * El front manda una clave temporal al azar en vez de usar la "123456" por
 * defecto del backend, que cualquiera podría adivinar.
 */
const USER = { id: 44, name: "Obispo Ariel", email: "ariel@example.com", role: "CARRIER", carrierId: 257 };

test.describe("Restablecer clave (admin)", () => {
  test.use({ permissions: ["clipboard-read", "clipboard-write"] });

  test("desde Usuarios: confirma, manda una clave al azar y la muestra para copiar", async ({ page }) => {
    await loginAs(page, "ADMIN");
    await page.route("**/api/users", (r) => fulfill(r, apiOk([USER])));
    await page.route("**/api/carriers*", (r) => fulfill(r, apiOk([])));

    let sentBody: { password?: string } | null = null;
    await page.route("**/api/users/44/reset-password", (route) => {
      sentBody = route.request().postDataJSON();
      return fulfill(route, apiOk({ ...USER, mustChangePassword: true }));
    });

    await page.goto("/users");
    await page.getByRole("button", { name: "Restablecer clave de Obispo Ariel" }).click();

    await expect(page.getByRole("heading", { name: "Restablecer Clave" })).toBeVisible();
    await page.getByRole("button", { name: "Restablecer Clave", exact: true }).click();

    await expect(page.getByRole("heading", { name: "Clave Restablecida" })).toBeVisible();
    const shown = (await page.getByTestId("temp-password").textContent())?.trim();

    expect(sentBody).not.toBeNull();
    const sent = sentBody!.password ?? "";
    expect(sent).toHaveLength(8);
    expect(sent).not.toBe("123456");
    expect(shown).toBe(sent);

    // Un clic dentro del modal no tiene que abrir la edición de la fila.
    await page.getByText("Pasale estos datos a la persona").click();
    await expect(page).toHaveURL(/\/users$/);

    await page.getByRole("button", { name: "Copiar al portapapeles" }).click();
    await expect(page.getByText("Copiado")).toBeVisible();
  });

  test("cada restablecimiento genera una clave distinta", async ({ page }) => {
    await loginAs(page, "ADMIN");
    await page.route("**/api/users", (r) => fulfill(r, apiOk([USER])));
    await page.route("**/api/carriers*", (r) => fulfill(r, apiOk([])));
    const sent: string[] = [];
    await page.route("**/api/users/44/reset-password", (route) => {
      sent.push(route.request().postDataJSON().password);
      return fulfill(route, apiOk({ ...USER, mustChangePassword: true }));
    });

    await page.goto("/users");
    for (let i = 0; i < 2; i++) {
      await page.getByRole("button", { name: "Restablecer clave de Obispo Ariel" }).click();
      await page.getByRole("button", { name: "Restablecer Clave", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Clave Restablecida" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("heading", { name: "Clave Restablecida" })).toHaveCount(0);
    }
    expect(sent).toHaveLength(2);
    expect(sent[0]).not.toBe(sent[1]);
  });

  test("si el backend falla, muestra su mensaje y no la clave", async ({ page }) => {
    await loginAs(page, "ADMIN");
    await page.route("**/api/users", (r) => fulfill(r, apiOk([USER])));
    await page.route("**/api/carriers*", (r) => fulfill(r, apiOk([])));
    await page.route("**/api/users/44/reset-password", (r) =>
      fulfill(r, apiError("El usuario con ID 44 no existe."), 404),
    );

    await page.goto("/users");
    await page.getByRole("button", { name: "Restablecer clave de Obispo Ariel" }).click();
    await page.getByRole("button", { name: "Restablecer Clave", exact: true }).click();

    await expect(page.getByText("El usuario con ID 44 no existe.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Clave Restablecida" })).toHaveCount(0);
  });

  test("desde Cuentas de Acceso de un transportista", async ({ page }) => {
    await loginAs(page, "ADMIN");
    await page.route("**/api/carriers**", (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith("/carriers/257")) {
        return fulfill(route, apiOk({ id: 257, name: "Transportes Ariel", cuit: "20-1-2", contactEmail: "", contactPhone: "", users: [USER], drivers: [], trucks: [] }));
      }
      if (url.pathname.endsWith("/carriers/257/history")) return fulfill(route, apiOk([]));
      return fulfill(route, apiOk([]));
    });
    let called = false;
    await page.route("**/api/users/44/reset-password", (route) => {
      called = true;
      return fulfill(route, apiOk({ ...USER, mustChangePassword: true }));
    });

    await page.goto("/carriers/257");
    await page.getByRole("button", { name: /Cuentas de Acceso/ }).click();
    await page.getByRole("button", { name: "Restablecer clave de Obispo Ariel" }).click();
    await page.getByRole("button", { name: "Restablecer Clave", exact: true }).click();

    await expect(page.getByRole("heading", { name: "Clave Restablecida" })).toBeVisible();
    expect(called).toBe(true);
  });

  test("un rol que no es ADMIN no ve el botón (el endpoint es solo ADMIN)", async ({ page }) => {
    await loginAs(page, "LOGISTICS");
    await page.route("**/api/carriers**", (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith("/carriers/257")) {
        return fulfill(route, apiOk({ id: 257, name: "Transportes Ariel", cuit: "20-1-2", contactEmail: "", contactPhone: "", users: [USER], drivers: [], trucks: [] }));
      }
      return fulfill(route, apiOk([]));
    });

    await page.goto("/carriers/257");
    await page.getByRole("button", { name: /Cuentas de Acceso/ }).click();
    await expect(page.getByText("ariel@example.com")).toBeVisible();
    await expect(page.getByRole("button", { name: /Restablecer clave/ })).toHaveCount(0);
  });
});
