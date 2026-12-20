# Checklist de infraestructura (Fase 0)

> **No se ejecuta todavía.** Crear proyectos y recursos en la nube genera costo y requiere la propuesta firmada. Los comandos quedan listos para que el EITOH los ejecute **después** de la activación. Ningún comando lleva contraseñas: los secretos se crean con valores generados en el momento y se guardan en Secret Manager.

## Decisiones previas

| Tema | Propuesta | Decide |
|---|---|---|
| Proyecto GCP | `famlab-prod` (y `famlab-stg`), separado de `famspi-sbox` | EITOH |
| Región | `us-east1` (cerca del Neon actual, `us-east-1` de AWS) | EITOH + Legal (transferencia) |
| Base de datos | Neon, **proyecto nuevo** `labcontrol`, PostgreSQL 17, ramas `main` y `staging` | EITOH |
| Dominio | Subdominio de Famproject, por ejemplo `labcontrol.<dominio>` | GM |
| Correo transaccional | A decidir (con SPF, DKIM y DMARC del subdominio) | EITOH |
| Presupuesto | Alerta al 50 / 90 / 100 % de USD 150 al mes | FBOH |

## Pasos (después de la activación)

```bash
# 1. Proyecto y APIs
gcloud projects create famlab-prod --name="FAM LabControl"
gcloud config set project famlab-prod
gcloud services enable run.googleapis.com secretmanager.googleapis.com artifactregistry.googleapis.com \
  cloudscheduler.googleapis.com iamcredentials.googleapis.com cloudbuild.googleapis.com

# 2. Cuentas de servicio
gcloud iam service-accounts create labcontrol-api  --display-name="LabControl API"
gcloud iam service-accounts create labcontrol-jobs --display-name="LabControl Jobs"

# 3. Secretos (valores generados, nunca escritos a mano en archivos)
openssl rand -hex 32 | gcloud secrets create LC_HMAC_TO_SPI   --data-file=-
openssl rand -hex 32 | gcloud secrets create LC_HMAC_FROM_SPI --data-file=-
openssl rand -hex 48 | gcloud secrets create LC_JWT_SECRET    --data-file=-
npx web-push generate-vapid-keys --json > vapid.json   # luego cargar public/private y borrar el archivo
#   gcloud secrets create LC_WEB_PUSH_PUBLIC_KEY  --data-file=<(jq -r .publicKey  vapid.json)
#   gcloud secrets create LC_WEB_PUSH_PRIVATE_KEY --data-file=<(jq -r .privateKey vapid.json) && rm vapid.json
#   LC_DB_URL_APP / LC_DB_URL_JOBS: cadenas de Neon de los roles lc_app_login / lc_jobs_login

# 4. Permisos mínimos
gcloud secrets add-iam-policy-binding LC_JWT_SECRET \
  --member=serviceAccount:labcontrol-api@famlab-prod.iam.gserviceaccount.com --role=roles/secretmanager.secretAccessor
#   (repetir por secreto; jobs solo los suyos)

# 5. Artifact Registry
gcloud artifacts repositories create labcontrol --repository-format=docker --location=us-east1
```

## En el lado del SPI (proyecto `famspi-sbox`)

- [ ] Secretos `LABCONTROL_HMAC_IN` y `LABCONTROL_HMAC_OUT`, con los mismos valores que `LC_HMAC_TO_SPI` y `LC_HMAC_FROM_SPI`, copiados de secreto a secreto, nunca por chat ni por archivo.
- [ ] `LABCONTROL_SA_EMAIL = labcontrol-api@famlab-prod.iam.gserviceaccount.com`.
- [ ] `LABCONTROL_WEBHOOK_URL`.
- [ ] La migración de `clients.labcontrol_enabled` aplicada en Neon antes del despliegue.

## Neon

- [ ] Proyecto `labcontrol` creado; el dueño (`neondb_owner`) **solo** se usa para migraciones.
- [ ] Roles de login `lc_app_login` (miembro de `lc_app`) y `lc_jobs_login` (miembro de `lc_jobs`), sin `BYPASSRLS`.
- [ ] Recuperación a un punto en el tiempo activada (7 días como mínimo).
- [ ] Rama `staging` y ramas por PR para probar migraciones.

## Verificación

- [ ] `gcloud run services describe` muestra la cuenta de servicio `labcontrol-api` (no la cuenta por defecto).
- [ ] La app se conecta como `lc_app_login`: `SELECT current_user` devuelve `lc_app_login`.
- [ ] La prueba de fuga de ADR-001 pasa contra la rama `staging` de Neon.
- [ ] Alerta de presupuesto creada.
