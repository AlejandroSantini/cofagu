import { test, expect, type Page } from "@playwright/test";
import { apiOk, fulfill, loginAs } from "./utils";

/**
 * CUIT opcional en Choferes y en Usuarios de Logística (intermediarios):
 * sale en la orden de carga. Sin formato fijo y no obligatorio — vacío se
 * manda como null.
 */
function textField(page: Page, labelText: string) {
  return page.locator("label", { hasText: labelText }).locator("xpath=following-sibling::div//input");
}
function selectField(page: Page, labelText: string) {
  return page.locator("label", { hasText: labelText }).locator("xpath=following-sibling::div//select");
}

test.describe("CUIT de choferes", () => {
  test("al crear un chofer se manda el CUIT cargado", async ({ page }) => {
    let body: Record<string, unknown> | null = null;
    await loginAs(page, "CARRIER");
    await page.route("**/api/drivers*", (r) => {
      if (r.request().method() === "POST") {
        body = r.request().postDataJSON();
        return fulfill(r, apiOk({ id: 1, ...body }));
      }
      return fulfill(r, apiOk([]));
    });

    await page.goto("/drivers");
    await page.getByRole("button", { name: "Nuevo Chofer" }).click();
    await textField(page, "Nombre y Apellido").fill("Augusto Emmanuel Walton");
    await textField(page, "DNI").fill("39579699");
    await textField(page, "CUIT (opcional)").fill("20395796993");
    await textField(page, "Teléfono").fill("3446112233");
    await page.getByRole("button", { name: "Guardar" }).click();

    await expect(page.getByText("Chofer creado con éxito")).toBeVisible();
    expect(body).toMatchObject({ name: "Augusto Emmanuel Walton", dni: "39579699", cuit: "20395796993" });
  });

  test("el CUIT es opcional: sin cargarlo se guarda igual y va como null", async ({ page }) => {
    let body: Record<string, unknown> | null = null;
    await loginAs(page, "CARRIER");
    await page.route("**/api/drivers*", (r) => {
      if (r.request().method() === "POST") {
        body = r.request().postDataJSON();
        return fulfill(r, apiOk({ id: 1, ...body }));
      }
      return fulfill(r, apiOk([]));
    });

    await page.goto("/drivers");
    await page.getByRole("button", { name: "Nuevo Chofer" }).click();
    await textField(page, "Nombre y Apellido").fill("Juan Pérez");
    await textField(page, "DNI").fill("12345678");
    await textField(page, "Teléfono").fill("3446112233");
    await page.getByRole("button", { name: "Guardar" }).click();

    await expect(page.getByText("Chofer creado con éxito")).toBeVisible();
    expect(body).toMatchObject({ cuit: null });
  });

  test("al editar un chofer se precarga su CUIT y se manda el nuevo", async ({ page }) => {
    let body: Record<string, unknown> | null = null;
    const driver = { id: 3, name: "Schierloh Sergio", dni: "29795373", cuit: "20.29795373.8", phone: "3446000000", carrierId: 10 };
    await loginAs(page, "CARRIER");
    await page.route("**/api/drivers*", (r) => fulfill(r, apiOk([driver])));
    await page.route("**/api/drivers/3", (r) => {
      if (r.request().method() === "PUT") {
        body = r.request().postDataJSON();
        return fulfill(r, apiOk({ ...driver, ...body }));
      }
      return fulfill(r, apiOk(driver));
    });

    await page.goto("/drivers/3");
    const cuit = textField(page, "CUIT (opcional)");
    await expect(cuit).toHaveValue("20.29795373.8");
    await cuit.fill("20-29795373-8");
    await page.getByRole("button", { name: "Guardar" }).click();

    await expect(page.getByText("Chofer actualizado con éxito")).toBeVisible();
    expect(body).toMatchObject({ cuit: "20-29795373-8" });
  });
});

test.describe("CUIT de usuarios de logística", () => {
  test("al crear una logística se puede cargar su CUIT", async ({ page }) => {
    let body: Record<string, unknown> | null = null;
    await loginAs(page, "ADMIN");
    await page.route("**/api/users", (r) => fulfill(r, apiOk([])));
    await page.route("**/api/carriers*", (r) => fulfill(r, apiOk([])));
    await page.route("**/api/users/register", (r) => {
      body = r.request().postDataJSON();
      return fulfill(r, apiOk({ id: 99, ...body }));
    });

    await page.goto("/users");
    await page.getByRole("button", { name: "Nuevo Usuario" }).click();
    await textField(page, "Nombre Completo").fill("FIOROTTO ADRIÁN");
    await textField(page, "Correo Electrónico").fill("fiorotto@logistica.com");
    await textField(page, "Contraseña").fill("strongpassword123");
    await expect(textField(page, "CUIT (opcional)")).toHaveCount(0); // rol por defecto: Balanza
    await selectField(page, "Rol de Usuario").selectOption("LOGISTICS");
    await textField(page, "CUIT (opcional)").fill("23.24118247.9");
    await page.getByRole("button", { name: "Crear Cuenta" }).click();

    await expect(page.getByText("Usuario creado con éxito")).toBeVisible();
    expect(body).toMatchObject({ role: "LOGISTICS", cuit: "23.24118247.9" });
  });

  test("al editar una logística se precarga su CUIT", async ({ page }) => {
    let body: Record<string, unknown> | null = null;
    const user = { id: 7, name: "FIOROTTO ADRIÁN", email: "fiorotto@logistica.com", role: "LOGISTICS", cuit: "23.24118247.9" };
    await loginAs(page, "ADMIN");
    await page.route("**/api/users", (r) => fulfill(r, apiOk([user])));
    await page.route("**/api/carriers*", (r) => fulfill(r, apiOk([])));
    await page.route("**/api/users/7", (r) => {
      if (r.request().method() === "PUT") {
        body = r.request().postDataJSON();
        return fulfill(r, apiOk({ ...user, ...body }));
      }
      return fulfill(r, apiOk(user));
    });

    await page.goto("/users/7");
    const cuit = textField(page, "CUIT (opcional)");
    await expect(cuit).toHaveValue("23.24118247.9");
    await cuit.fill("");
    await page.getByRole("button", { name: "Guardar Cambios" }).click();

    await expect(page.getByText("Usuario actualizado")).toBeVisible();
    expect(body).toMatchObject({ cuit: null });
  });

  test("a un usuario que no es logística no se le manda CUIT", async ({ page }) => {
    let body: Record<string, unknown> | null = null;
    await loginAs(page, "ADMIN");
    await page.route("**/api/users", (r) => fulfill(r, apiOk([])));
    await page.route("**/api/carriers*", (r) => fulfill(r, apiOk([])));
    await page.route("**/api/users/register", (r) => {
      body = r.request().postDataJSON();
      return fulfill(r, apiOk({ id: 98, ...body }));
    });

    await page.goto("/users");
    await page.getByRole("button", { name: "Nuevo Usuario" }).click();
    await textField(page, "Nombre Completo").fill("Juan Balanza");
    await textField(page, "Correo Electrónico").fill("juan@cofagu.com");
    await textField(page, "Contraseña").fill("clave-123456");
    await page.getByRole("button", { name: "Crear Cuenta" }).click();

    await expect(page.getByText("Usuario creado con éxito")).toBeVisible();
    expect(body).not.toHaveProperty("cuit");
  });
});
