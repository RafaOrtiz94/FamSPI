// El Blue Sheet es uno por cliente. Desde una oportunidad se abre el de su cuenta;
// sin cuenta, la ruta vieja muestra cómo vincularla.
const BASE = "/dashboard/crm-fam";

export const accountBlueSheetPath = (accountId) => `${BASE}/accounts/${accountId}/blue-sheet`;

export const blueSheetPathFor = (opp) => (opp?.account_id ? accountBlueSheetPath(opp.account_id) : `${BASE}/opportunities/${opp?.id}/blue-sheet`);
