import React, { useEffect, useId, useLayoutEffect, useRef } from 'react';
import { MAX_CAUSAS, SEIS_M, causasDe } from '../../../shared/flows.js';

// Lado y columna de cada M en el dibujo (3 arriba, 3 abajo)
const LUGAR = Object.fromEntries(SEIS_M.map(([k], i) => [k, { lado: i < 3 ? 'sup' : 'inf', col: i % 3 }]));

/** Medidas en px: formulario (con botones) y reporte (más chico) */
const MED = {
  form: { lbl: 40, lblW: 196, gap: 8, btn: 28, fila: 34, margen: 18, hueco: 74, alto: 180, min: 0.75, lblX: 0.9 },
  rep: { lbl: 18, lblW: 104, gap: 2, btn: 0, fila: 14, margen: 5, hueco: 42, alto: 150, min: 0.4, lblX: 0.92 },
};

/** Acomoda el pescado: cada mitad mide solo lo que ocupan sus causas */
function acomodar(pez, { rep, readOnly }) {
  const W = pez?.clientWidth;
  if (!W) return;
  const m = rep ? MED.rep : MED.form;
  const svg = pez.querySelector('svg');
  const q = (c) => svg.querySelector(`.${c}`);
  const dibujar = (yE, H, dS, dI, sc, J, lbl) => {
    const J3 = J[2];
    const e = 18 * sc;
    q('p-huesos').innerHTML = J.map((x) => `<path d="M${x - dS} ${lbl} L${x} ${yE}"/><path d="M${x - dI} ${H - lbl} L${x} ${yE}"/>`).join('');
    q('p-cola').setAttribute('transform', `translate(4 ${yE}) scale(${sc})`);
    Object.entries({ x: 4 + 106 * sc, y: yE - e / 2, width: Math.max(0, J3 - 106 * sc), height: e }).forEach(([a, v]) => q('p-espina').setAttribute(a, v));
    q('p-cabeza').setAttribute('transform', `translate(${J3} ${yE}) scale(${sc})`);
  };
  const cats = [...pez.querySelectorAll('.pez-cat')].map((el) => ({
    el,
    ...LUGAR[el.dataset.cat],
    celdas: [...el.querySelectorAll('.pez-celda')],
    altos: [],
    mas: el.querySelector('.pez-mas'),
    lbl: el.querySelector('.pez-lbl'),
  }));

  // Pantalla angosta (celular): el pescado dibujado y debajo cada M en su tarjeta
  const pila = !rep && W <= 720;
  pez.classList.toggle('pila', pila);
  if (pila) {
    pez.style.height = '';
    cats.forEach((c) => [c.lbl, c.mas, ...c.celdas].forEach((x) => { if (x) x.removeAttribute('style'); }));
    svg.setAttribute('viewBox', '0 0 1000 300');
    dibujar(150, 300, 90, 90, 0.85, [350, 600, 870], 20);
    return;
  }

  let sc = 0.5;
  let geo;
  for (let paso = 0; paso < 4; paso += 1) {
    const J3 = W - 8 - 126 * sc;
    const J1 = W * 0.365;
    const sep = (J3 - J1) / 2;
    const bw = sep - m.hueco;
    const mitad = (lado) => {
      const cs = cats.filter((c) => c.lado === lado);
      const max = Math.max(1, ...cs.map((c) => c.celdas.length));
      const filas = [];
      for (let r = 0; r < max; r += 1) {
        let h = m.fila;
        cs.forEach((c) => {
          const cel = c.celdas[r];
          if (!cel) return;
          const t = cel.firstElementChild;
          cel.style.width = `${bw}px`;
          cel.style.height = 'auto';
          t.classList.add('midiendo');
          c.altos[r] = Math.max(m.fila, t.scrollHeight + 3);
          h = Math.max(h, c.altos[r]);
          t.classList.remove('midiendo');
        });
        filas.push(h);
      }
      const extra = !readOnly && cs.some((c) => c.mas && c.celdas.length === max);
      const ys = [];
      let y = m.lbl + m.margen;
      filas.forEach((h) => { ys.push(y); y += h + m.gap; });
      const yBtn = y;
      if (extra) y += m.btn;
      const alto = y + 6;
      // entre más alto es un renglón, más parada la espina, para que no lo cruce la de al lado
      const pend = Math.min(0.75, (m.hueco - 12) / Math.max(...filas), 165 / (alto - m.lbl));
      return { filas, ys, yBtn, alto, pend };
    };
    geo = { J3, J1, sep, bw, sup: mitad('sup'), inf: mitad('inf') };
    const nueva = Math.min(rep ? 0.62 : 1, Math.max(m.min, Math.min(geo.sup.alto, geo.inf.alto) / m.alto));
    // la última vuelta no puede crecer: la cabeza se saldría del dibujo
    sc = paso < 3 ? nueva : Math.min(sc, nueva);
  }
  const medio = rep ? 5 : 8;
  const yE = geo.sup.alto + medio;
  const H = yE + medio + geo.inf.alto;
  pez.style.height = `${H}px`;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const J = [geo.J1, geo.J1 + geo.sep, geo.J3];
  // hasta la espina (yE) siguen la misma inclinación
  dibujar(yE, H, geo.sup.pend * (yE - m.lbl), geo.inf.pend * (H - yE - m.lbl), sc, J, m.lbl);
  cats.forEach((c) => {
    const g = geo[c.lado];
    const sup = c.lado === 'sup';
    const xs = J[c.col] - g.pend * ((sup ? yE : H - yE) - m.lbl);
    const poner = (el, y, h, x, w) => {
      el.style.left = `${x}px`;
      el.style.top = `${sup ? y : H - y - h}px`;
      el.style.height = `${h}px`;
      if (w) el.style.width = `${w}px`;
    };
    const lw = Math.min(m.lblW, geo.sep - 16);
    poner(c.lbl, 0, m.lbl, xs - lw * m.lblX, lw);
    const xDe = (y) => xs + g.pend * (y - m.lbl) - 8 - geo.bw;
    c.celdas.forEach((cel, r) => {
      // cada causa mide lo suyo y queda apoyada en la línea de su renglón
      const y = g.ys[r] + (sup ? g.filas[r] - c.altos[r] : 0);
      poner(cel, y, c.altos[r], xDe(y), geo.bw);
    });
    if (c.mas) {
      const yb = c.celdas.length < g.ys.length ? g.ys[c.celdas.length] : g.yBtn;
      poner(c.mas, yb, m.btn, xDe(yb));
    }
  });
}

/**
 * Diagrama de pescado (6M). Cada espina empieza con una causa y se pueden agregar hasta MAX_CAUSAS.
 * ish = { maquinaria: ['causa', …], … } (los datos anteriores eran un solo texto). rep = versión del reporte.
 */
export function Pescado({ ish = {}, onChange, readOnly, rep }) {
  const ref = useRef(null);
  const id = useId().replace(/\W/g, '');
  const soloLectura = readOnly || rep;
  useLayoutEffect(() => {
    const el = ref.current;
    el.acomodar = () => acomodar(el, { rep, readOnly: soloLectura });
    el.acomodar();
  });
  useEffect(() => {
    const el = ref.current;
    const ro = new ResizeObserver(() => el.acomodar());
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const foco = useRef(null);
  useEffect(() => {
    if (!foco.current) return;
    ref.current.querySelector(`[data-causa="${foco.current}"]`)?.focus();
    foco.current = null;
  });

  return (
    <div className={`pez-box ${rep ? 'rep' : ''}`}>
      <div className="pez" ref={ref}>
        <svg className="pez-svg" aria-hidden="true">
          <defs>
            <linearGradient id={`e${id}`} x1="0" x2="1"><stop offset="0" stopColor="#8b98ac" /><stop offset=".55" stopColor="#4b5d78" /><stop offset="1" stopColor="#24334a" /></linearGradient>
            <linearGradient id={`c${id}`} x1="0" x2="1" y1="0" y2="1"><stop offset="0" stopColor="#3a4d69" /><stop offset="1" stopColor="#1a2638" /></linearGradient>
            <linearGradient id={`k${id}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#bcc5d1" /><stop offset="1" stopColor="#5a6b84" /></linearGradient>
          </defs>
          <g className="p-huesos" fill="none" stroke="#7d8ba0" strokeWidth={rep ? 1.6 : 3} strokeLinecap="round" />
          <path className="p-cola" d="M0 -114 C 54 -94, 68 -34, 108 -9 L108 9 C 68 34, 54 94, 0 114 C 4 56, 10 24, 32 0 C 10 -24, 4 -56, 0 -114 Z" fill={`url(#k${id})`} />
          <rect className="p-espina" fill={`url(#e${id})`} />
          <g className="p-cabeza">
            <path d="M-30 -124 C 42 -118, 102 -64, 126 -16 C 110 -14, 102 -6, 102 0 C 102 6, 110 14, 126 16 C 102 64, 42 118, -30 124 C -4 62, 0 30, 0 0 C 0 -30, -4 -62, -30 -124 Z" fill={`url(#c${id})`} />
            <circle cx="40" cy="-38" r="15" fill="#fff" /><circle cx="43" cy="-38" r="6.5" fill="#24334a" />
          </g>
        </svg>
        {SEIS_M.map(([k, l]) => {
          const todas = causasDe(ish, k);
          const causas = soloLectura ? todas.filter((c) => c.trim()) : todas;
          const cambiar = (lista) => onChange({ ...ish, [k]: lista });
          return (
            <div className="pez-cat" data-cat={k} key={k}>
              <div className="pez-lbl">{l}</div>
              {causas.map((c, i) => (
                <div className="pez-celda" key={i}>
                  {soloLectura ? <div className="pez-in ro">{c}</div> : (
                    <textarea
                      rows={1}
                      className={`pez-in ${c.trim() ? 'lleno' : ''}`}
                      data-causa={`${k}-${i}`}
                      aria-label={`${l}, causa ${i + 1}`}
                      placeholder="Escribe la causa…"
                      value={c}
                      onChange={(e) => cambiar(causas.map((x, j) => (j === i ? e.target.value : x)))}
                    />
                  )}
                  {!soloLectura && i > 0 && (
                    <button type="button" className="pez-x" title="Quitar esta causa" aria-label={`Quitar causa ${i + 1} de ${l}`} onClick={() => cambiar(causas.filter((_, j) => j !== i))}>×</button>
                  )}
                </div>
              ))}
              {!soloLectura && causas.length < MAX_CAUSAS && (
                <button type="button" className="pez-mas" onClick={() => { foco.current = `${k}-${causas.length}`; cambiar([...causas, '']); }}>+ Agregar causa</button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
