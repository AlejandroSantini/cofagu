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
 *
 * Después, por video, el admin pidió tener la llave en el LISTADO de
 * Transportistas (crea las cuentas desde ahí) y que Personal / Usuarios
 * muestre solo al personal propio, con buscador. `GET /carriers` no trae los
 * usuarios: las cuentas salen de `GET /users` (lista completa) por carrierId.
 */
const STAFF = { id: 50, name: "Juan Balanza", email: "juan@cofagu.com", role: "EMPLOYEE", carrierId: null };
const CARRIER_USER = { id: 44, name: "Obispo Ariel", email: "ariel@example.com", role: "CARRIER", carrierId: 257 };
const CARRIER_USER_2 = { id: 45, name: "Ariel Socio", email: "socio@example.com", role: "CARRIER", carrierId: 257 };
const CARRIER = { id: 257, name: "Transportes Ariel", cuit: "20-1-2", contactEmail: "", contactPhone: "" };

test.describe("Restablecer clave (admin)", () => {
  test.use({ permissions: ["clipboard-read", "clipboard-write"] });

  test("desde Usuarios: confirma, manda una clave al azar y la muestra para copiar", async ({ page }) => {
    await loginAs(page, "ADMIN");
    await page.route("**/api/users", (r) => fulfill(r, apiOk([STAFF])));
    await page.route("**/api/carriers*", (r) => fulfill(r, apiOk([])));

    let sentBody: { password?: string } | null = null;
    await page.route("**/api/users/50/reset-password", (route) => {
      sentBody = route.request().postDataJSON();
      return fulfill(route, apiOk({ ...STAFF, mustChangePassword: true }));
    });

    await page.goto("/users");
    await page.getByRole("button", { name: "Restablecer clave de Juan Balanza" }).click();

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
    await page.route("**/api/users", (r) => fulfill(r, apiOk([STAFF])));
    await page.route("**/api/carriers*", (r) => fulfill(r, apiOk([])));
    const sent: string[] = [];
    await page.route("**/api/users/50/reset-password", (route) => {
      sent.push(route.request().postDataJSON().password);
      return fulfill(route, apiOk({ ...STAFF, mustChangePassword: true }));
    });

    await page.goto("/users");
    for (let i = 0; i < 2; i++) {
      await page.getByRole("button", { name: "Restablecer clave de Juan Balanza" }).click();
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
    await page.route("**/api/users", (r) => fulfill(r, apiOk([STAFF])));
    await page.route("**/api/carriers*", (r) => fulfill(r, apiOk([])));
    await page.route("**/api/users/50/reset-password", (r) =>
      fulfill(r, apiError("El usuario con ID 50 no existe."), 404),
    );

    await page.goto("/users");
    await page.getByRole("button", { name: "Restablecer clave de Juan Balanza" }).click();
    await page.getByRole("button", { name: "Restablecer Clave", exact: true }).click();

    await expect(page.getByText("El usuario con ID 50 no existe.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Clave Restablecida" })).toHaveCount(0);
  });

  test("desde el listado de Transportistas, con la cuenta sacada de /users", async ({ page }) => {
    await loginAs(page, "ADMIN");
    await page.route("**/api/users", (r) => fulfill(r, apiOk([STAFF, CARRIER_USER])));
    await page.route("**/api/carriers**", (r) =>
      fulfill(r, { success: true, data: [CARRIER, { ...CARRIER, id: 300, name: "Sin Cuenta SRL" }], pagination: { total: 2, page: 1, limit: 20 } }),
    );
    let sentTo = 0;
    await page.route("**/api/users/*/reset-password", (route) => {
      sentTo = Number(new URL(route.request().url()).pathname.split("/").at(-2));
      return fulfill(route, apiOk({ ...CARRIER_USER, mustChangePassword: true }));
    });

    await page.goto("/carriers");
    await expect(page.getByText("Sin Cuenta SRL")).toBeVisible();
    // Un transportista sin cuenta de acceso no tiene llave.
    await expect(page.getByRole("button", { name: /Restablecer clave/ })).toHaveCount(1);

    await page.getByRole("button", { name: "Restablecer clave de Transportes Ariel" }).click();
    await expect(page.getByText("Obispo Ariel (ariel@example.com)")).toBeVisible();
    await page.getByRole("button", { name: "Restablecer Clave", exact: true }).click();

    await expect(page.getByRole("heading", { name: "Clave Restablecida" })).toBeVisible();
    await expect(page.getByText("ariel@example.com", { exact: true })).toBeVisible();
    expect(sentTo).toBe(44);
    // No abrió el detalle del transportista.
    await expect(page).toHaveURL(/\/carriers$/);
  });

  test("transportista con dos cuentas: pregunta a cuál restablecer", async ({ page }) => {
    await loginAs(page, "ADMIN");
    await page.route("**/api/users", (r) => fulfill(r, apiOk([CARRIER_USER, CARRIER_USER_2])));
    await page.route("**/api/carriers**", (r) =>
      fulfill(r, { success: true, data: [CARRIER], pagination: { total: 1, page: 1, limit: 20 } }),
    );
    let sentTo = 0;
    await page.route("**/api/users/*/reset-password", (route) => {
      sentTo = Number(new URL(route.request().url()).pathname.split("/").at(-2));
      return fulfill(route, apiOk({ ...CARRIER_USER_2, mustChangePassword: true }));
    });

    await page.goto("/carriers");
    await page.getByRole("button", { name: "Restablecer clave de Transportes Ariel" }).click();
    await page.locator("label", { hasText: "Cuenta" }).locator("xpath=following-sibling::div//select").selectOption("45");
    await page.getByRole("button", { name: "Restablecer Clave", exact: true }).click();

    await expect(page.getByRole("heading", { name: "Clave Restablecida" })).toBeVisible();
    await expect(page.getByText("socio@example.com", { exact: true })).toBeVisible();
    expect(sentTo).toBe(45);
  });

  test("desde Cuentas de Acceso de un transportista", async ({ page }) => {
    await loginAs(page, "ADMIN");
    await page.route("**/api/users", (r) => fulfill(r, apiOk([CARRIER_USER])));
    await page.route("**/api/carriers**", (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith("/carriers/257")) {
        return fulfill(route, apiOk({ ...CARRIER, users: [CARRIER_USER], drivers: [], trucks: [] }));
      }
      return fulfill(route, apiOk([]));
    });
    let called = false;
    await page.route("**/api/users/44/reset-password", (route) => {
      called = true;
      return fulfill(route, apiOk({ ...CARRIER_USER, mustChangePassword: true }));
    });

    await page.goto("/carriers/257");
    await page.getByRole("button", { name: /Cuentas de Acceso/ }).click();
    await page.getByRole("button", { name: "Restablecer clave de Obispo Ariel" }).click();
    await page.getByRole("button", { name: "Restablecer Clave", exact: true }).click();

    await expect(page.getByRole("heading", { name: "Clave Restablecida" })).toBeVisible();
    expect(called).toBe(true);
  });

  test("un rol que no es ADMIN no ve la llave ni pide /users", async ({ page }) => {
    await loginAs(page, "LOGISTICS");
    let usersRequested = false;
    await page.route("**/api/users", (r) => {
      usersRequested = true;
      return fulfill(r, apiOk([CARRIER_USER]));
    });
    await page.route("**/api/carriers**", (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith("/carriers/257")) {
        return fulfill(route, apiOk({ ...CARRIER, users: [CARRIER_USER], drivers: [], trucks: [] }));
      }
      return fulfill(route, { success: true, data: [CARRIER], pagination: { total: 1, page: 1, limit: 20 } });
    });

    await page.goto("/carriers");
    await expect(page.getByText("Transportes Ariel")).toBeVisible();
    await expect(page.getByRole("button", { name: /Restablecer clave/ })).toHaveCount(0);

    await page.goto("/carriers/257");
    await page.getByRole("button", { name: /Cuentas de Acceso/ }).click();
    await expect(page.getByText("ariel@example.com")).toBeVisible();
    await expect(page.getByRole("button", { name: /Restablecer clave/ })).toHaveCount(0);
    expect(usersRequested).toBe(false);
  });
});

test.describe("Personal / Usuarios — solo personal propio, con buscador", () => {
  const USERS = [
    STAFF,
    { id: 51, name: "Marta Logística", email: "marta@logi.com", role: "LOGISTICS", carrierId: null },
    { id: 52, name: "Pedro Playa", email: "pedro@cofagu.com", role: "PLAYERO", carrierId: null },
    CARRIER_USER,
    CARRIER_USER_2,
  ];

  test.beforeEach(async ({ page }) => {
    await loginAs(page, "ADMIN");
    await page.route("**/api/users", (r) => fulfill(r, apiOk(USERS)));
    await page.route("**/api/carriers*", (r) => fulfill(r, apiOk([])));
  });

  test("no lista las cuentas de transportistas", async ({ page }) => {
    await page.goto("/users");
    await expect(page.getByText("Juan Balanza")).toBeVisible();
    await expect(page.getByText("Marta Logística")).toBeVisible();
    await expect(page.getByText("Obispo Ariel")).toHaveCount(0);
    await expect(page.getByText("Ariel Socio")).toHaveCount(0);
    await expect(page.getByText("Total: 3", { exact: true })).toBeVisible();
  });

  test("el buscador filtra por nombre y por email", async ({ page }) => {
    await page.goto("/users");
    const search = page.getByPlaceholder("Buscar por nombre o email...");

    await search.fill("pedro");
    await expect(page.getByText("Pedro Playa")).toBeVisible();
    await expect(page.getByText("Juan Balanza")).toHaveCount(0);

    await search.fill("LOGI.COM");
    await expect(page.getByText("Marta Logística")).toBeVisible();
    await expect(page.getByText("Pedro Playa")).toHaveCount(0);

    // Una cuenta de transportista no aparece ni buscándola.
    await search.fill("ariel");
    await expect(page.getByText("No hay usuarios que coincidan con la búsqueda.")).toBeVisible();
  });

  test("al crear un usuario no se ofrece el rol Transportistas", async ({ page }) => {
    await page.goto("/users");
    await page.getByRole("button", { name: "Nuevo Usuario" }).click();
    const role = page.locator("label", { hasText: "Rol de Usuario" }).locator("xpath=following-sibling::div//select");
    await expect(role.locator("option", { hasText: "Logísticas" })).toHaveCount(1);
    await expect(role.locator("option", { hasText: "Transportistas" })).toHaveCount(0);
  });
});
