// Accesorios obligatorios de inversiones adicionales. Debe coincidir con
// backend/src/modules/business-case/investmentRequiredItems.js (el backend
// los lista como pendientes de cantidad y rechaza quitarlos; esto adelanta el efecto en la UI).
export const REQUIRED_INVESTMENT_RULES = Object.freeze([
  { trigger: "impresora", required: ["tinta", "a4 printer paper"] },
  { trigger: "impresora zebra termica zd230 ethernet y usb", required: ["etiquetas"] },
]);

export const normalizeInvestmentName = (value) =>
  String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

const isCatalogItem = (row) => row?.parent_catalog_id == null;
const hasQuantity = (row) => Number(row?.quantity) > 0;

const findByName = (items, name) =>
  items.find((row) => isCatalogItem(row) && normalizeInvestmentName(row.name) === name) || null;

// Disparadores con cantidad que exigen este item (para el badge y el bloqueo).
export const getActiveTriggersFor = (items, item) => {
  if (!isCatalogItem(item)) return [];
  const key = normalizeInvestmentName(item.name);
  return REQUIRED_INVESTMENT_RULES
    .filter((rule) => rule.required.includes(key))
    .map((rule) => findByName(items, rule.trigger))
    .filter((trigger) => trigger && hasQuantity(trigger));
};

// Requeridos con disparador activo y sin cantidad: quedan "pendientes de
// cantidad" (no se inventa un 1). Devuelve [{ item, trigger }].
export const getPendingRequiredItems = (items) => {
  const pending = [];
  REQUIRED_INVESTMENT_RULES.forEach((rule) => {
    const trigger = findByName(items, rule.trigger);
    if (!trigger || !hasQuantity(trigger)) return;
    rule.required.forEach((requiredName) => {
      const required = findByName(items, requiredName);
      if (!required || hasQuantity(required) || pending.some((entry) => entry.item.id === required.id)) return;
      pending.push({ item: required, trigger });
    });
  });
  return pending;
};
