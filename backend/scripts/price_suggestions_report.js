/**
 * Mide el motor de precios contra las ofertas aceptadas/enviadas (solo lectura).
 * Uso (staging local): node scripts/price_suggestions_report.js [--details]
 */
const db = require("../src/config/db");
const priceSuggestions = require("../src/modules/business-case/priceSuggestions.service");

(async () => {
  const details = process.argv.includes("--details");
  const { rows } = await db.query(
    `SELECT DISTINCT business_case_id FROM bc_offer_versions
      WHERE business_case_id IS NOT NULL AND status IN ('accepted', 'sent')`,
  );
  const total = { compared: 0, matched: 0, withSuggestion: 0, products: 0 };
  for (const { business_case_id: id } of rows) {
    try {
      const { summary, referenceSource, blockedEquipment, items } = await priceSuggestions.getSuggestions(id);
      Object.keys(total).forEach((key) => { total[key] += summary[key] || 0; });
      console.log(`${id.slice(0, 8)} ref=${referenceSource} prod=${summary.products} sug=${summary.withSuggestion} `
        + `comp=${summary.compared} ok=${summary.matched} acc=${summary.accuracyPercent ?? "-"}% `
        + `bloq=${blockedEquipment.map((b) => `${b.equipmentName}:${(b.reasons[0] || "").slice(0, 50)}`).join(" | ") || "-"}`);
      if (details) {
        items.filter((item) => item.matchesReference === false).slice(0, 5).forEach((item) => {
          console.log(`   ${item.code} ${String(item.productName || "").slice(0, 30)} motor=${item.suggestedKitPrice} oferta=${item.referenceKitPrice} dif=${item.diffPercent}%`);
        });
      }
    } catch (error) {
      console.log(`${id.slice(0, 8)} ERROR ${error.message}`);
    }
  }
  const accuracy = total.compared ? ((total.matched / total.compared) * 100).toFixed(2) : "-";
  console.log(`TOTAL bc=${rows.length} prod=${total.products} sug=${total.withSuggestion} comp=${total.compared} ok=${total.matched} acc=${accuracy}% (meta 99.9%)`);
  await db.end?.();
  process.exit(0);
})();
