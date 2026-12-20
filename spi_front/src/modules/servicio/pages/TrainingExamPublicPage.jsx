import React, { useEffect, useState } from "react";
import axios from "axios";
import { Link, useParams } from "react-router-dom";
import { FiAlertTriangle, FiCheckCircle, FiClock, FiCopy, FiLoader, FiXCircle } from "react-icons/fi";

const DEFAULT_PROD_API_ORIGIN = "https://spi-backend-983537733948.us-central1.run.app";
const apiOrigin = () => {
  const raw = process.env.REACT_APP_API_ABSOLUTE_URL || process.env.REACT_APP_API_URL || process.env.REACT_APP_API_BASE_URL || "";
  const value = String(raw).trim().replace(/\/+$/, "");
  return (value || DEFAULT_PROD_API_ORIGIN).replace(/\/api\/v1$/i, "").replace(/\/api$/i, "");
};
const client = axios.create({ baseURL: `${apiOrigin()}/api/v1/training-exam/public`, withCredentials: false, timeout: 90000 });
const fieldClass = "w-full rounded-xl border border-slate-300 bg-white px-3 text-base focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-200";
const Shell = ({ children }) => <main className="mx-auto max-w-2xl space-y-5 p-4 sm:p-6">{children}</main>;

const Header = ({ data }) => (
  <header>
    <p className="text-xs uppercase tracking-[0.08em] text-slate-500">F.ST-08 · Evaluación del entrenamiento{data.level_label ? ` · Nivel ${data.level_label}` : ""}</p>
    <h1 className="mt-1 text-xl font-semibold text-slate-900">{data.client_name || "Entrenamiento"}</h1>
    <p className="text-sm text-slate-600">
      {[data.equipment_name || data.equipment, data.equipment_serial && `Serie ${data.equipment_serial}`, data.responsible_name && `Instructor: ${data.responsible_name}`].filter(Boolean).join(" · ")}
    </p>
  </header>
);

/** Resultado personal: el participante ve su nota y la corrección de cada respuesta. */
const ResultView = ({ token, resultKey }) => {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    client.get(`/${token}/resultado/${resultKey}`).then((res) => setData(res.data.data)).catch((e) => setError(e?.response?.data?.message || "Enlace inválido"));
  }, [token, resultKey]);
  if (!data) return <Shell>{error ? <p className="text-center text-red-700">{error}</p> : <FiLoader className="mx-auto animate-spin" />}</Shell>;
  const graded = data.status === "graded";
  return (
    <Shell>
      <Header data={data} />
      <section className={`flex items-start gap-3 rounded-2xl p-5 ${!graded ? "bg-slate-100 text-slate-800" : data.passed ? "bg-emerald-50 text-emerald-900" : "bg-red-50 text-red-900"}`}>
        {!graded ? <FiClock className="mt-1 shrink-0" size={20} /> : data.passed ? <FiCheckCircle className="mt-1 shrink-0" size={20} /> : <FiXCircle className="mt-1 shrink-0" size={20} />}
        <div>
          <p className="font-semibold">{data.participant}</p>
          {graded ? (
            <>
              <p className="text-3xl font-semibold tabular-nums">{data.percent} %</p>
              <p className="text-sm">{data.passed ? "Aprobado" : "No aprobado"} · mínimo {data.pass_percent} %</p>
            </>
          ) : (
            <p className="text-sm">Tu evaluación está pendiente de calificación. Vuelve a abrir este enlace más tarde.</p>
          )}
        </div>
      </section>
      {data.comments ? <p className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-700"><span className="font-medium">Comentarios del evaluador:</span> {data.comments}</p> : null}
      <ol className="space-y-3">
        {data.questions.map((q, i) => (
          <li key={q.id} className="space-y-1 rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-sm font-medium text-slate-900">{i + 1}. {q.text}</p>
            <p className="whitespace-pre-wrap text-sm text-slate-700">{q.answer}</p>
            {q.grade ? <p className={`text-xs font-semibold ${q.grade === "Correcta" ? "text-emerald-700" : q.grade === "Parcial" ? "text-amber-700" : "text-red-700"}`}>{q.grade}</p> : null}
          </li>
        ))}
      </ol>
    </Shell>
  );
};

/** F.ST-08 en línea: cada asistente elige su nombre y responde las preguntas del nivel elegido. */
const TrainingExamPublicPage = () => {
  const { token, resultKey } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [participantId, setParticipantId] = useState("");
  const [answers, setAnswers] = useState({});
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(null);

  useEffect(() => {
    if (resultKey) return;
    client.get(`/${token}`).then((res) => setData(res.data.data)).catch((e) => setError(e?.response?.data?.message || "Enlace inválido"));
  }, [token, resultKey]);

  if (resultKey) return <ResultView token={token} resultKey={resultKey} />;
  if (!data) return <Shell>{error ? <p className="text-center text-red-700">{error}</p> : <FiLoader className="mx-auto animate-spin" />}</Shell>;

  const answered = data.questions.filter((q) => String(answers[q.id] || "").trim()).length;
  const pending = data.participants.filter((p) => !p.responded);
  const canSend = participantId && answered === data.questions.length && !sending;

  const send = async () => {
    setSending(true);
    setError(null);
    try {
      const res = await client.post(`/${token}`, { participant_id: participantId, answers });
      setDone(res.data.data);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      setError(e?.response?.data?.message || "No se pudo registrar la evaluación");
    } finally {
      setSending(false);
    }
  };

  if (done) {
    const resultUrl = `${window.location.origin}${done.result_path}`;
    return (
      <Shell>
        <section className="flex items-start gap-3 rounded-2xl bg-emerald-50 p-5 text-emerald-900">
          <FiCheckCircle className="mt-0.5 shrink-0" size={20} />
          <div className="min-w-0 space-y-2">
            <p className="font-semibold">¡Gracias, {done.participant}! Tu evaluación quedó registrada.</p>
            <p className="text-sm">Guarda este enlace: ahí verás tu calificación cuando el evaluador la revise.</p>
            <Link to={done.result_path} className="block break-all text-sm font-semibold text-blue-700 underline">{resultUrl}</Link>
            <button type="button" onClick={() => navigator.clipboard?.writeText(resultUrl)} className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3 py-1.5 text-sm font-semibold">
              <FiCopy size={14} /> Copiar enlace
            </button>
          </div>
        </section>
      </Shell>
    );
  }

  return (
    <Shell>
      <Header data={data} />
      {data.closed || !pending.length ? (
        <section className="flex items-start gap-3 rounded-2xl bg-slate-100 p-4 text-slate-700">
          <FiAlertTriangle className="mt-0.5 shrink-0" />
          <p className="text-sm">{data.closed ? "Este entrenamiento ya fue cerrado." : "Todos los participantes ya respondieron la evaluación. ¡Gracias!"}</p>
        </section>
      ) : (
        <>
          <section className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4">
            <label htmlFor="participant" className="text-sm font-medium text-slate-800">Tu nombre *</label>
            <select id="participant" value={participantId} onChange={(e) => setParticipantId(e.target.value)} className={`min-h-12 ${fieldClass}`}>
              <option value="">Elige tu nombre…</option>
              {pending.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
            </select>
            <p className="text-xs text-slate-500">Si no ves tu nombre, avisa al instructor: solo aparecen los participantes registrados en la asistencia.</p>
          </section>

          <ol className="space-y-3">
            {data.questions.map((q, i) => (
              <li key={q.id} className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4">
                <label htmlFor={`q-${q.id}`} className="block text-sm font-medium text-slate-900">{i + 1}. {q.text}</label>
                <textarea id={`q-${q.id}`} rows={3} maxLength={3000} value={answers[q.id] || ""} onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))} className={`py-2 ${fieldClass}`} />
              </li>
            ))}
          </ol>

          {error && <p className="text-sm text-red-700">{error}</p>}
          <button type="button" disabled={!canSend} onClick={send} className="min-h-12 w-full rounded-2xl bg-blue-600 px-4 font-semibold text-white disabled:opacity-50">
            {sending ? "Enviando…" : !participantId ? "Elige tu nombre para enviar" : `Enviar evaluación (${answered}/${data.questions.length})`}
          </button>
        </>
      )}
    </Shell>
  );
};

export default TrainingExamPublicPage;
