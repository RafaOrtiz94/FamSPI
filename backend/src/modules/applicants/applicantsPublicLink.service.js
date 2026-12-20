/**
 * Enlace publico de postulacion por vacante (reemplaza Google Forms + Apps Script).
 * TH genera el enlace de una solicitud de personal; el postulante llena el formulario
 * y entra por importApplicant directo al pipeline de esa vacante.
 */
const crypto = require("crypto");
const db = require("../../config/db");
const { importApplicant } = require("./applicants.service");

const OPEN_STATUSES = ["aprobada", "en_proceso"];
const MAX_FILE_BYTES = 5 * 1024 * 1024;

// Campos que el formulario publico puede enviar (mismos nombres que leia mapApplicantToProfile
// desde Google Forms). Todo lo demas se descarta: estado, cargo y vacante los fija el servidor.
const ALLOWED_FIELDS = [
  "nombres", "apellidos", "email", "celular", "cedula", "pasaporte_no", "nacionalidad",
  "fecha_de_nacimiento", "lugar_de_nacimiento", "lugar_de_residencia", "estado_civil", "genero",
  "tipo_de_sangre", "vive_con", "personas_que_dependen_de_usted", "numero_de_hijos", "nombre_conyuge",
  "c_c_conyuge", "nombre_primer_hijo_a", "c_c_primer_hijo_a", "fecha_de_nacimiento_primer_hijo_a",
  "nombre_segundo_hijo_a", "c_c_segundo_hijo_a", "fecha_de_nacimiento_segundo_hijo_a",
  "nivel_instruccion", "institucion_educativa_colegio", "titulo_recibido_colegio", "ciudad_pais_colegio",
  "institucion_educativa_universidad", "titulo_recibido_universidad",
  "institucion_educativa_cuarto_nivel", "titulo_recibido_cuarto_nivel",
  "institucion_capacitacion_1", "tema_capacitacion_1", "ciudad_pais_capacitacion_1", "numero_horas_capacitacion_1",
  "institucion_capacitacion_2", "tema_capacitacion_2", "ciudad_pais_capacitacion_2", "numero_horas_capacitacion_2",
  "nombre_empresa_1", "tiempo_empresa_1", "cargo_empresa_1", "funciones_empresa_1",
  "nombre_empresa_2", "tiempo_empresa_2", "cargo_empresa_2", "funciones_empresa_2",
  "nombres_persona_1", "celular_persona_1", "ocupacion_persona_1", "tiempo_de_conocerlo_persona_1",
  "nombres_persona_2", "celular_persona_2", "ocupacion_persona_2", "tiempo_de_conocerlo_persona_2",
  "empresa_contacto_1", "nombre_contacto_1", "celular_contacto_1", "cargo_contacto_1",
  "empresa_contacto_2", "nombre_contacto_2", "celular_contacto_2", "cargo_contacto_2",
  "padece_actualmente_alguna_enfermedad_persistente", "describa_la_enfermedad_persistente",
  "padece_o_ha_padecido_alguna_enfermedad_laboral", "describa_la_enfermedad_laboral",
  "toma_actualmente_alguna_medicacion_de_uso_continuo",
  "ha_sido_sometido_a_alguna_cirugia_en_los_ultimos_seis_meses",
  "tiene_alguna_discapacidad", "tipo_de_discapacidad", "porcentaje_de_discapacidad", "no_carnet",
  "tiene_seguro_de_vida_o_salud",
  "estaria_dispuesto_a_cambiar_de_lugar_de_residencia",
  "aceptaria_viajar_eventualmente_fuera_y_dentro_de_la_ciudad", "posee_movilizacion_propia",
  "tiene_licencia_de_manejo", "escoja_tipo_licencia",
  "medio_por_el_que_conocio_de_la_vacante", "auto_identificacion", "aspiracion_salarial",
  "en_cuanto_tiempo_podria_incorporarse",
  "curriculum_vitae_base64", "curriculum_vitae_file_name", "curriculum_vitae_mime",
  "carta_de_motivacion_base64", "carta_de_motivacion_file_name", "carta_de_motivacion_mime",
];

const httpError = (status, message) => Object.assign(new Error(message), { status });

const base64Bytes = (value) => Math.floor((String(value || "").replace(/^data:[^,]*,/, "").length * 3) / 4);

const getOrCreatePublicLink = async (requestId) => {
  const { rows } = await db.query(
    "SELECT id, status, public_apply_token FROM personnel_requests WHERE id = $1",
    [requestId]
  );
  const request = rows[0];
  if (!request) throw httpError(404, "Solicitud no encontrada");
  if (request.public_apply_token) return { token: request.public_apply_token, status: request.status };

  const token = crypto.randomBytes(18).toString("base64url");
  await db.query(
    "UPDATE personnel_requests SET public_apply_token = $2 WHERE id = $1 AND public_apply_token IS NULL",
    [requestId, token]
  );
  const again = await db.query("SELECT public_apply_token, status FROM personnel_requests WHERE id = $1", [requestId]);
  return { token: again.rows[0].public_apply_token, status: again.rows[0].status };
};

const findRequestByToken = async (token) => {
  const value = String(token || "").trim();
  if (!value) throw httpError(404, "Enlace no valido");
  const { rows } = await db.query(
    `SELECT pr.id, pr.request_number, pr.position_title, pr.position_type, pr.status,
            pr.main_responsibilities, pr.education_level, pr.years_experience, d.name AS department_name
       FROM personnel_requests pr
       LEFT JOIN departments d ON d.id = pr.department_id
      WHERE pr.public_apply_token = $1
      LIMIT 1`,
    [value]
  );
  if (!rows[0]) throw httpError(404, "Enlace no valido");
  return rows[0];
};

const getPublicVacancy = async (token) => {
  const request = await findRequestByToken(token);
  return {
    position_title: request.position_title,
    position_type: request.position_type,
    department_name: request.department_name,
    main_responsibilities: request.main_responsibilities,
    education_level: request.education_level,
    years_experience: request.years_experience,
    open: OPEN_STATUSES.includes(String(request.status || "").toLowerCase()),
  };
};

const submitPublicApplication = async (token, body = {}, context = {}) => {
  const request = await findRequestByToken(token);
  if (!OPEN_STATUSES.includes(String(request.status || "").toLowerCase())) {
    throw httpError(409, "Esta vacante ya no recibe postulaciones.");
  }
  if (body.acepta_tratamiento_datos !== true) {
    throw httpError(400, "Debes aceptar el tratamiento de tus datos personales.");
  }
  if (!body.curriculum_vitae_base64) throw httpError(400, "Adjunta tu hoja de vida.");
  for (const key of ["curriculum_vitae_base64", "carta_de_motivacion_base64"]) {
    if (body[key] && base64Bytes(body[key]) > MAX_FILE_BYTES) {
      throw httpError(413, "Cada archivo debe pesar maximo 5 MB.");
    }
  }

  const payload = {};
  for (const key of ALLOWED_FIELDS) {
    const value = body[key];
    if (value !== undefined && value !== null && value !== "") payload[key] = typeof value === "string" ? value : String(value);
  }
  payload.puesto_al_que_aplica = request.position_title;

  return importApplicant(payload, {
    ...context,
    personnelRequestId: request.id,
    applicantSource: "enlace_publico",
    rejectExistingEmail: true,
    requireCv: true,
    uploadTimeoutMs: 30000,
  });
};

module.exports = { getOrCreatePublicLink, getPublicVacancy, submitPublicApplication, ALLOWED_FIELDS };
