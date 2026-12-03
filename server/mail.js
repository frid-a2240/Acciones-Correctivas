import nodemailer from 'nodemailer';
import { q } from './db.js';

let transporter = null;
if (process.env.SMTP_HOST) {
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
}
export const smtpActivo = () => !!transporter;

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// función que revisa si un texto tiene forma de correo electrónico
const valido = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || '').trim());

/**
 * Envía (o registra, si no hay SMTP configurado) un correo. Nunca lanza error.
 * htmlBitacora: lo que se guarda en «Correos enviados» si no debe quedar el original (ej. códigos de acceso).
 */
export async function enviarCorreo({ to, subject, html, htmlBitacora }) {
  const para = [...new Set((to || []).filter(valido).map((e) => e.trim().toLowerCase()))];
  if (!para.length) return;
  let estado = 'simulado';
  let error = null;
  if (transporter) {
    try {
      await transporter.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to: para.join(', '), subject, html });
      estado = 'enviado';
    } catch (e) {
      estado = 'error';
      error = e.message;
      console.error('[correo] error:', e.message);
    }
  } else {
    console.log(`[correo simulado] ${subject} → ${para.join(', ')}`);
  }
  try {
    await q('INSERT INTO emails (para, asunto, html, estado, error) VALUES ($1, $2, $3, $4, $5)', [para.join(', '), subject, htmlBitacora || html, estado, error]);
  } catch (e) {
    console.error('[correo] no se pudo registrar en la bitácora:', e.message);
  }
}

export function plantilla({ titulo, mensaje, extra = '', url, boton = 'Abrir en el sistema' }) {
  return `
<div style="font-family:Segoe UI,Arial,sans-serif;background:#f4f6f9;padding:24px">
  <div style="max-width:600px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;border:1px solid #e3e8ef">
    <div style="background:#24334a;padding:16px 24px;color:#fff;font-weight:700;font-size:15px">
      ISP · Sistema de Acciones Correctivas / Preventivas
    </div>
    <div style="height:4px;background:#00afaa"></div>
    <div style="padding:24px;color:#24334a;font-size:14px;line-height:1.55">
      <h2 style="margin:0 0 10px;font-size:18px">${esc(titulo)}</h2>
      <p style="margin:0 0 14px">${mensaje}</p>
      ${extra}
      ${url ? `<p style="margin:22px 0 0"><a href="${url}" style="display:inline-block;background:#00afaa;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">${esc(boton)}</a></p>` : ''}
    </div>
    <div style="padding:12px 24px;background:#f4f6f9;color:#6b778a;font-size:12px">Correo automático, no es necesario responder.</div>
  </div>
</div>`;
}

export function tablaAcciones(rows, colEstatus = 'Estatus') {
  if (!rows?.length) return '';
  const th = 'style="text-align:left;padding:8px;background:#e6f7f6;color:#24334a;font-size:12px"';
  const td = 'style="padding:8px;border-bottom:1px solid #e3e8ef;font-size:13px"';
  return `<table style="width:100%;border-collapse:collapse;margin:8px 0">
    <tr><th ${th}>Actividad</th><th ${th}>Responsable</th><th ${th}>Fecha</th><th ${th}>${esc(colEstatus)}</th></tr>
    ${rows.map((r) => `<tr><td ${td}>${esc(r.actividad)}</td><td ${td}>${esc(r.responsable)}</td><td ${td}>${esc(r.fecha)}</td><td ${td}>${esc(r.estatus)}</td></tr>`).join('')}
  </table>`;
}
