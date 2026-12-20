# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: spi_front\e2e\viaticos-week-tabs.spec.js >> pestanas por semana: abre la pendiente, muestra su plazo y la enviada aparte
- Location: spi_front\e2e\viaticos-week-tabs.spec.js:45:1

# Error details

```
Error: page.goto: Protocol error (Page.navigate): Cannot navigate to invalid URL
Call log:
  - navigating to "/login", waiting until "load"

```

# Test source

```ts
  1  | // Inicio de sesion de las cuentas de prueba (prueba.<rol>) por el acceso local del login.
  2  | const { expect } = require("@playwright/test");
  3  | 
  4  | function testPassword() {
  5  |   const password = process.env.STAGING_TEST_PASSWORD;
  6  |   if (!password) {
  7  |     throw new Error("Falta STAGING_TEST_PASSWORD (secreto STAGING_TEST_USERS_PASSWORD del proyecto famspi-sbox).");
  8  |   }
  9  |   return password;
  10 | }
  11 | 
  12 | async function loginAs(page, role) {
> 13 |   await page.goto("/login");
     |              ^ Error: page.goto: Protocol error (Page.navigate): Cannot navigate to invalid URL
  14 |   // La marca del ambiente confirma que no se esta probando contra produccion.
  15 |   await expect(page.getByRole("status", { name: /Ambiente STAGING/i })).toBeVisible({ timeout: 30000 });
  16 |   await page.getByRole("button", { name: "Acceso pasantes" }).click();
  17 |   await page.getByRole("textbox", { name: "Usuario" }).fill(`prueba.${role}`);
  18 |   await page.getByRole("textbox", { name: "Contraseña" }).fill(testPassword());
  19 |   await page.getByRole("button", { name: "Ingresar como pasante" }).click();
  20 |   await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30000 });
  21 | }
  22 | 
  23 | module.exports = { loginAs };
  24 | 
```