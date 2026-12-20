// Ejecuta el corte semanal de viaticos SOLO contra la base local de staging (puerto 5544).
const fs = require("node:fs");
const backend = require("node:path").resolve(__dirname, "../..");
Object.assign(process.env, {
  NODE_ENV: "staging", DB_HOST: "localhost", DB_PORT: "5544", DB_USER: "famspi_staging", DB_NAME: "famspi_staging", DB_SSL: "false",
  DB_PASSWORD: fs.readFileSync(`${process.env.LOCALAPPDATA}/FamSPI-staging/db_password.txt`, "utf8").trim(),
  DISABLE_MAIL: "true", EMAIL_NOTIFICATIONS_ENABLED: "false", NOTIFICATIONS_EMAIL_ENABLED: "false",
  NOTIFICATIONS_PUSH_ENABLED: "false", DISABLE_GCHAT: "true", ENABLE_JOBS: "false",
});
process.chdir(backend);
const service = require(`${backend}/src/modules/viaticos/viaticos.service`);
service.expireOverdueAllowances({ now: new Date(process.argv[2] || Date.now()) })
  .then((result) => { console.log(JSON.stringify(result)); process.exit(0); })
  .catch((error) => { console.error(error); process.exit(1); });
