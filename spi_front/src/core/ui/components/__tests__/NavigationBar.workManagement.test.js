jest.mock("react-router-dom", () => ({ NavLink: () => null, useLocation: () => ({ pathname: "/" }) }), { virtual: true });

jest.mock("../../../auth/AuthContext", () => ({ useAuth: () => ({}) }));
jest.mock("../../../hooks/useAuditStatus", () => () => ({}));

const React = require("react");
const { render, screen, within } = require("@testing-library/react");
const NavigationBarModule = require("../NavigationBar");
const NavigationBar = NavigationBarModule.default;
const { getPriorityGroups } = NavigationBarModule;

const hasWorkManagement = (groups) => Object.values(groups).some((group) => group.some((link) => link?.path === "/dashboard/work-management"));
const hasConsumablesControl = (groups) => Object.values(groups).some((group) => group.some((link) => link?.path === "/dashboard/purchases/workspace/consumibles"));

describe("Work Management en la barra de navegacion", () => {
 it.each([
  ["finanzas", "jefe_financiero"],
  ["financiero", "financiero"],
  ["talento_humano", "jefe_talento_humano"],
  ["calidad", "calidad"],
  ["comercial", "comercial"],
  ["servicio_tecnico", "jefe_servicio"],
 ])("lo ve cualquier colaborador interno (%s / %s)", (scope, role) => {
  expect(hasWorkManagement(getPriorityGroups(scope, role, false, []))).toBe(true);
 });

 it("no lo ven los usuarios externos", () => {
  expect(hasWorkManagement(getPriorityGroups("ing_servicio_ext", "ing_servicio_ext", false, []))).toBe(false);
  expect(hasWorkManagement(getPriorityGroups("esp_app_ext", "esp_app_ext", false, []))).toBe(false);
 });

 it("no se repite si el area ya lo tenia", () => {
  const groups = getPriorityGroups("jefe_ti", "jefe_ti", false, []);
  const count = Object.values(groups).flat().filter((link) => link?.path === "/dashboard/work-management").length;
  expect(count).toBe(1);
 });
});

describe("Navegacion movil", () => {
 it("monta el dock en document.body para mantenerlo anclado al viewport", () => {
  const dashboardContainer = document.createElement("div");
  dashboardContainer.style.transform = "translateZ(0)";
  document.body.appendChild(dashboardContainer);

  const { unmount } = render(React.createElement(NavigationBar), { container: dashboardContainer });
  const mobileNav = screen.getByRole("navigation", { name: /Navegaci.n principal/i });

  expect(within(dashboardContainer).queryByRole("navigation", { name: /Navegaci.n principal/i })).toBeNull();
  expect(mobileNav).toBeTruthy();

  unmount();
  dashboardContainer.remove();
 });
});

describe("Control de Consumibles en la barra de navegacion", () => {
 it("lo muestra al jefe financiero", () => {
  expect(hasConsumablesControl(getPriorityGroups("finanzas", "jefe_financiero", false, []))).toBe(true);
 });

 it("no amplia el acceso al financiero sin jefatura", () => {
  expect(hasConsumablesControl(getPriorityGroups("finanzas", "financiero", false, []))).toBe(false);
 });
});
