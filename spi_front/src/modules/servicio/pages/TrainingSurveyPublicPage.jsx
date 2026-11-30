import React, { useEffect, useMemo, useState } from "react";
import axios from "axios";
import { useParams } from "react-router-dom";
import { FiAlertTriangle, FiCheckCircle, FiLoader } from "react-icons/fi";

const DEFAULT_PROD_API_ORIGIN = "https://spi-backend-983537733948.us-central1.run.app";
const apiOrigin = () => {
  const raw = process.env.REACT_APP_API_ABSOLUTE_URL || process.env.REACT_APP_API_URL || process.env.REACT_APP_API_BASE_URL || "";
  const value = String(raw).trim().replace(/\/+$/, "");
  return (value || DEFAULT_PROD_API_ORIGIN).replace(/\/api\/v1$/i, "").replace(/\/api$/i, "");
};
const client = axios.create({ baseURL: `${apiOrigin()}/api/v1/training-survey/public`, withCredentials: false, timeout: 60000 });

const SCORES = [4, 3, 2, 1];

/** F.ST-06 en línea: cada participante elige su nombre y responde la encuesta de satisfacción. */
const TrainingSurveyPublicPage = () => {
  const { token } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [participantId, setParticipantId] = useState("");
  const [answers, setAnswers] = useState({});
  const [observations, setObservations] = useState("");
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(null);

  useEffect(() => {
    client.get(`/${token}`).then((res) => setData(res.data.data)).catch((e) => setError(e?.response?.data?.message || "Enlace inválido"));
  }, [token]);

  const keys = useMemo(() => (data?.sections || []).flatMap((s) => s.questions.map((q) => q.key)), [data]);
  const answered = keys.filter((key) => answers[key]).length;
  const pendingParticipants = (data?.participants || []).filter((p) => !p.responded);
  const canSend = participantId && answered === keys.length && !sending;

  const send = async () => {
    setSending(true);
    setError(null);
    try {
      const res = await client.post(`/${token}`, { participant_id: participantId, answers, observations });
      setDone(res.data.data);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      setError(e?.response?.data?.message || "No se pudo registrar la encuesta");
    } finally {
      setSending(false);
    }
  };

  if (!data) {
    return <main className="mx-auto max-w-xl p-6 text-center">{error ? <p className="text-red-700">{error}</p> : <FiLoader className="mx-auto animate-spin" />}</main>;
  }

  if (done) {
    return (
      <main className="mx-auto max-w-xl p-4 sm:p-6">
        <section className="flex items-start gap-3 rounded-2xl bg-emerald-50 p-5 text-emerald-900">
          <FiCheckCircle className="mt-0.5 shrink-0" size={20} />
          <div>
            <p className="font-semibold">¡Gracias, {done.participant}!</p>
            <p className="text-sm">Tu encuesta de satisfacción quedó registrada. Ya puedes cerrar esta página.</p>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-2xl space-y-5 p-4 sm:p-6">
      <header>
        <p className="text-xs uppercase tracking-[0.08em] text-slate-500">F.ST-06 · Encuesta de satisfacción de la capacitación</p>
        <h1 className="mt-1 text-xl font-semibold text-slate-900">{data.client_name || "Capacitación"}</h1>
        <p className="text-sm text-slate-600">
          {[data.equipment_name, data.equipment_serial && `Serie ${data.equipment_serial}`, data.responsible_name && `Instructor: ${data.responsible_name}`].filter(Boolean).join(" · ")}
        </p>
      </header>

      {data.closed || !pendingParticipants.length ? (
        <section className="flex items-start gap-3 rounded-2xl bg-slate-100 p-4 text-slate-700">
          <FiAlertTriangle className="mt-0.5 shrink-0" />
          <p className="text-sm">{data.closed ? "Esta capacitación ya fue cerrada." : "Todos los participantes ya respondieron la encuesta. ¡Gracias!"}</p>
        </section>
      ) : (
        <>
          <section className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4">
            <label htmlFor="participant" className="text-sm font-medium text-slate-800">Tu nombre *</label>
            <select
              id="participant"
              value={participantId}
              onChange={(e) => setParticipantId(e.target.value)}
              className="min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-200"
            >
              <option value="">Elige tu nombre…</option>
              {pendingParticipants.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
            </select>
            <p className="text-xs text-slate-500">Si no ves tu nombre, avisa al instructor: solo aparecen los participantes registrados en la asistencia.</p>
          </section>

          <p className="text-sm text-slate-600">
            Marca de 4 a 1: {SCORES.map((s) => `${s} ${data.scale?.[s] || ""}`).join(" · ")}.
          </p>

          {data.sections.map((section) => (
            <section key={section.title} className="rounded-2xl border border-slate-200 bg-white">
              <h2 className="border-b border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900">{section.title}</h2>
              <ul className="divide-y divide-slate-100">
                {section.questions.map((q) => (
                  <li key={q.key} className="space-y-2 px-4 py-3">
                    <p className="text-sm text-slate-800">{q.label}</p>
                    <div role="radiogroup" aria-label={q.label} className="grid grid-cols-4 gap-2">
                      {SCORES.map((s) => {
                        const active = answers[q.key] === s;
                        return (
                          <button
                            key={s}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => setAnswers((prev) => ({ ...prev, [q.key]: s }))}
                            className={`min-h-11 rounded-xl border text-sm font-semibold transition-colors ${active ? "border-blue-600 bg-blue-600 text-white" : "border-slate-300 bg-white text-slate-700"}`}
                          >
                            {s}
                            <span className="block text-[10px] font-normal opacity-80">{data.scale?.[s]}</span>
                          </button>
                        );
                      })}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}

          <section className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4">
            <label htmlFor="obs" className="text-sm font-medium text-slate-800">Observaciones</label>
            <textarea id="obs" rows={3} value={observations} onChange={(e) => setObservations(e.target.value)} maxLength={1500} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-base focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-200" />
          </section>

          {error && <p className="text-sm text-red-700">{error}</p>}
          <button type="button" disabled={!canSend} onClick={send} className="min-h-12 w-full rounded-2xl bg-blue-600 px-4 font-semibold text-white disabled:opacity-50">
            {sending ? "Enviando…" : !participantId ? "Elige tu nombre para enviar" : `Enviar encuesta (${answered}/${keys.length})`}
          </button>
        </>
      )}
    </main>
  );
};

export default TrainingSurveyPublicPage;
