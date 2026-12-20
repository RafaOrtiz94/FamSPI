# CONTEXT.md — org-structure (Estructura de la compañía)

## 1. Descripción
Organigrama interactivo de FamProject: áreas, cargos, quién los ocupa (con su foto de Mi Perfil), a quién reportan, país (Ecuador / Perú / ambos), misión, funciones, alcance, documento de perfil de cargo y líneas de comunicación entre cargos. Lo consulta todo el personal interno; lo mantienen Talento Humano y gerencia. Creado 2026-11-30 desde el organigrama "PRESENTACIÓN ORGANIGRAMA".

## 2. Endpoints (`/api/v1/org-structure`, todos con `verifyToken`)
- `GET /` — estructura completa `{ areas, positions[ holders[] ], links }`. Cualquier usuario autenticado.
- Solo `requireRole(["talento_humano", "gerencia"])` (grupos de `ROLE_GROUPS`; admin pasa siempre):
  - `GET /users` — usuarios para enlazar personas a un cargo (excluye `prueba.*`).
  - `POST /areas`, `PUT /areas/:id` — crear / renombrar área (nombre oficial, español, color).
  - `POST /positions`, `PUT /positions/:id`, `DELETE /positions/:id` — cargos. Valida: nombre obligatorio, jefe obligatorio (salvo el cargo raíz), sin ciclos (no puede reportar a sí mismo ni a alguien de su equipo), no se elimina el raíz ni un cargo con personas a cargo.
  - `POST /positions/:id/profile-document` — multipart `file` (PDF o Word, máx. 15 MB). Se guarda en Drive `Talento Humano/Perfiles de cargo` (en el staging local se simula).
  - `POST /links`, `DELETE /links/:id` — líneas de comunicación (par único sin importar el sentido).

## 3. Base de datos (migración `375_org_structure.sql`, idempotente, con carga inicial)
- `org_areas` — áreas del organigrama (distintas de `departments`, que usan permisos y aprobaciones).
- `org_positions` — cargo con `parent_id` (reporta a), `area_id`, `country` (`ec|pe|both`), `mission`, `functions[]`, `scope`, `profile_doc_*`.
- `org_position_holders` — personas en el cargo; `user_id` opcional (sin usuario se muestra `display_name`). Un cargo puede tener varias personas y una persona varios cargos.
- `org_comm_links` — coordinación entre dos cargos con descripción.
- La carga inicial enlaza cada persona con su usuario solo si apellido y nombre coinciden con un único usuario (`fullname` viene como "APELLIDOS NOMBRES"). En staging quedó sin enlazar Daniela Altamirano (no tiene usuario).

## 4. Frontend
- Ruta `/dashboard/estructura` (`spi_front/src/modules/shared/pages/EstructuraCompaniaPage.jsx`), menú "Estructura de la compañía" en Personas para todo usuario interno (no externos). Sin entrada en el catálogo de módulos, así que no se puede deshabilitar por usuario.
- Componentes en `spi_front/src/modules/shared/org-structure/`: `OrgCanvas` (vista general + árbol por área + curvas de comunicación), `PositionDrawer` (detalle y acciones de edición), `PositionFormModal` (+ `AreaFormModal`), `orgUtils` (roles editores, fotos), `orgChart.css` (conectores punteados).
- El panel lateral tiene z-index sobre los `Modal`: la página lo oculta mientras hay un formulario o confirmación abiertos.

## 5. Riesgos / pendientes
- Migración 375 aplicada en Neon producción el 2026-11-30 (23 de 24 personas enlazadas; Daniela Altamirano sin usuario).
- Las fotos son miniaturas de Drive de Mi Perfil; quien no tenga foto sale con iniciales.
- El enlace del documento de perfil se comparte con el dominio `fam-project.com` (si falla, queda con los permisos de la carpeta).
