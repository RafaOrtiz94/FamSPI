import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import { FiPrinter } from "react-icons/fi";
import Modal from "../../../../core/ui/components/Modal";
import famLogo from "../../../../assets/famproject_logo.png";
import { fmtCumple } from "./cumpleanosLabels";

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Tamaño A5 horizontal a 96 ppp: la vista previa y la impresión usan el mismo documento.
const CARD_W = 794;
const CARD_H = 559;

// Confeti y globos decorativos en tonos claros (sin fondos oscuros).
const DECOR = `
<svg class="decor" viewBox="0 0 320 559" aria-hidden="true">
  <g opacity=".9">
    <circle cx="40" cy="60" r="7" fill="#BAE6FD"/><circle cx="270" cy="40" r="5" fill="#FDE68A"/>
    <circle cx="290" cy="150" r="8" fill="#C7D2FE"/><circle cx="30" cy="250" r="5" fill="#FBCFE8"/>
    <circle cx="285" cy="330" r="6" fill="#BAE6FD"/><circle cx="55" cy="470" r="8" fill="#C7D2FE"/>
    <circle cx="250" cy="505" r="5" fill="#FDE68A"/>
    <rect x="215" y="95" width="12" height="5" rx="2.5" transform="rotate(35 221 97)" fill="#FCD34D"/>
    <rect x="70" y="150" width="12" height="5" rx="2.5" transform="rotate(-25 76 152)" fill="#93C5FD"/>
    <rect x="240" y="420" width="12" height="5" rx="2.5" transform="rotate(20 246 422)" fill="#F9A8D4"/>
    <rect x="20" y="380" width="12" height="5" rx="2.5" transform="rotate(-40 26 382)" fill="#A5B4FC"/>
  </g>
  <g>
    <path d="M232 250 q0 -38 26 -38 q26 0 26 38 q0 26 -26 40 q-26 -14 -26 -40z" fill="#BFDBFE"/>
    <path d="M258 290 q-6 30 6 60" stroke="#93C5FD" stroke-width="1.5" fill="none"/>
    <path d="M196 220 q0 -32 22 -32 q22 0 22 32 q0 22 -22 34 q-22 -12 -22 -34z" fill="#FDE68A"/>
    <path d="M218 254 q8 34 -4 70" stroke="#FCD34D" stroke-width="1.5" fill="none"/>
  </g>
</svg>`;

function buildCardHtml({ nombre, vigencia, qr, logo }) {
  const nameSize = nombre.length > 34 ? 22 : nombre.length > 24 ? 26 : 32;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Día libre por cumpleaños · ${esc(nombre)}</title><style>
  @page { size: A5 landscape; margin: 0; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html, body { margin: 0; padding: 0; background: #fff; }
  body { font-family: "Segoe UI", system-ui, -apple-system, Roboto, Arial, sans-serif; color: #0F172A; }
  .card { position: relative; width: ${CARD_W}px; height: ${CARD_H}px; display: grid; grid-template-columns: 330px minmax(0, 1fr); overflow: hidden; background: #fff; }
  .left { position: relative; padding: 34px 32px; background: linear-gradient(160deg, #E0F2FE 0%, #F0F9FF 45%, #EEF2FF 100%); border-right: 1px dashed #BAE6FD; display: flex; flex-direction: column; }
  .decor { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  .logo { position: relative; align-self: flex-start; height: 52px; width: auto; max-width: 170px; border-radius: 14px; background: #fff; border: 1px solid #E0F2FE; padding: 8px 12px; object-fit: contain; }
  .hello { position: relative; margin-top: auto; }
  .eyebrow { font-size: 11px; font-weight: 700; letter-spacing: .16em; text-transform: uppercase; color: #0369A1; }
  .hb { margin: 8px 0 0; font-size: 36px; line-height: 1.02; font-weight: 800; letter-spacing: -.02em; color: #1E3A8A; }
  .name { margin: 14px 0 0; font-size: ${nameSize}px; line-height: 1.1; font-weight: 700; color: #0F172A; word-break: break-word; }
  .from { margin-top: 10px; font-size: 13px; color: #475569; }
  .right { padding: 34px 36px 26px; display: flex; flex-direction: column; }
  .gift { display: inline-flex; align-self: flex-start; align-items: center; gap: 6px; padding: 5px 12px; border-radius: 999px; background: #EFF6FF; border: 1px solid #DBEAFE; color: #1D4ED8; font-size: 12px; font-weight: 700; }
  h2 { margin: 12px 0 4px; font-size: 26px; line-height: 1.15; color: #0F172A; }
  .lead { margin: 0; font-size: 14px; line-height: 1.5; color: #475569; }
  .row { display: grid; grid-template-columns: 182px 1fr; gap: 22px; align-items: center; margin: auto 0; }
  .qr { border: 1px solid #DBEAFE; border-radius: 20px; padding: 10px; background: #fff; text-align: center; }
  .qr img { width: 160px; height: 160px; display: block; margin: 0 auto; }
  .qr span { display: block; margin-top: 4px; font-size: 11px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; color: #2563EB; }
  ol { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; }
  li { display: grid; grid-template-columns: 26px 1fr; gap: 10px; align-items: start; font-size: 13px; line-height: 1.4; color: #334155; }
  li b { display: block; color: #0F172A; font-size: 14px; }
  .n { width: 26px; height: 26px; border-radius: 999px; background: #2563EB; color: #fff; font-weight: 700; font-size: 13px; display: flex; align-items: center; justify-content: center; }
  .foot { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; padding-top: 12px; border-top: 1px solid #F1F5F9; font-size: 12px; color: #475569; }
  .valid { white-space: nowrap; padding: 6px 12px; border-radius: 999px; background: #F0F9FF; border: 1px solid #E0F2FE; color: #0F172A; }
  .valid strong { color: #0369A1; }
</style></head><body>
<div class="card">
  <section class="left">
    ${DECOR}
    <img class="logo" src="${esc(logo)}" alt="FAM" />
    <div class="hello">
      <div class="eyebrow">Para ti, de parte de FAM</div>
      <p class="hb">¡Feliz<br/>cumpleaños!</p>
      <p class="name">${esc(nombre)}</p>
      <p class="from">Gracias por ser parte del equipo. Este día es para celebrarte.</p>
    </div>
  </section>
  <section class="right">
    <span class="gift">🎁 Tu regalo</span>
    <h2>Un día libre para disfrutar</h2>
    <p class="lead">Elige el día que prefieras dentro de tu vigencia y deja todo coordinado con tu jefe.</p>
    <div class="row">
      <div class="qr"><img src="${qr}" alt="Código QR" /><span>Escanéame</span></div>
      <ol>
        <li><span class="n">1</span><div><b>Escanea el código</b>Te lleva a Permisos y vacaciones en SPI.</div></li>
        <li><span class="n">2</span><div><b>Sube la coordinación</b>Captura o PDF del acuerdo con tu jefe.</div></li>
        <li><span class="n">3</span><div><b>Elige tu día</b>Un día laborable; queda en tu calendario.</div></li>
      </ol>
    </div>
    <div class="foot">
      <span class="valid">Válido del <strong>${esc(vigencia.desde)}</strong> al <strong>${esc(vigencia.hasta)}</strong></span>
      <span>Talento Humano · Tarjeta personal e intransferible</span>
    </div>
  </section>
</div>
</body></html>`;
}

// Tarjeta imprimible del día libre por cumpleaños. El QR lleva a Permisos del colaborador.
const CumpleanosTarjetaModal = ({ benefit, onClose }) => {
  const [qr, setQr] = useState("");
  const [error, setError] = useState("");
  const [scale, setScale] = useState(0.6);
  const boxRef = useRef(null);
  const frameRef = useRef(null);

  useEffect(() => {
    if (!benefit?.qr_url) return;
    QRCode.toDataURL(benefit.qr_url, { width: 480, margin: 1, color: { dark: "#1E3A8A", light: "#FFFFFF" } })
      .then(setQr)
      .catch(() => setError("No se pudo dibujar el QR. Intenta cerrar y abrir la tarjeta."));
  }, [benefit?.qr_url]);

  // La vista previa escala la tarjeta real al ancho disponible (también en móvil).
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return undefined;
    const fit = () => setScale(Math.min(1, el.clientWidth / CARD_W));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const nombre = benefit?.user_fullname || benefit?.user_email || "Colaborador";
  const html = useMemo(
    () =>
      qr
        ? buildCardHtml({
            nombre,
            qr,
            logo: new URL(famLogo, window.location.origin).href,
            vigencia: { desde: fmtCumple(benefit?.cycle_start), hasta: fmtCumple(benefit?.cycle_end) },
          })
        : "",
    [qr, nombre, benefit?.cycle_start, benefit?.cycle_end]
  );

  const imprimir = () => {
    const win = frameRef.current?.contentWindow;
    if (!win) return setError("La tarjeta aún no está lista. Espera un momento e intenta de nuevo.");
    win.focus();
    win.print();
  };

  return (
    <Modal open onClose={onClose} title="Tarjeta del día libre por cumpleaños" maxWidth="max-w-4xl">
      <div className="space-y-4">
        {error && <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}
        <p className="text-sm text-slate-600">Vista previa en tamaño A5 horizontal. Al imprimir, elige «Tamaño real» o «Ajustar a la página».</p>
        <div ref={boxRef} className="w-full">
          <div
            className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
            style={{ width: CARD_W * scale, height: CARD_H * scale }}
          >
            {html ? (
              <iframe
                ref={frameRef}
                title="Vista previa de la tarjeta"
                srcDoc={html}
                style={{ width: CARD_W, height: CARD_H, border: 0, transform: `scale(${scale})`, transformOrigin: "0 0" }}
              />
            ) : (
              <div className="h-full w-full animate-pulse bg-slate-100" />
            )}
          </div>
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 sm:min-h-[36px]">Cerrar</button>
          <button type="button" onClick={imprimir} disabled={!html} className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700 active:scale-[0.97] disabled:opacity-50 sm:min-h-[36px]">
            <FiPrinter size={15} aria-hidden="true" /> Imprimir tarjeta
          </button>
        </div>
      </div>
    </Modal>
  );
};

export default CumpleanosTarjetaModal;
