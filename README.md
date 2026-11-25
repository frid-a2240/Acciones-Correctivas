# ISP · Sistema de Acciones Correctivas / Acciones Preventivas (CAPA)

React (Vite) + Node/Express + PostgreSQL local (base `capa` en `localhost:5432`, conexión en `DATABASE_URL` del `.env`).
Las tablas se crean solas al arrancar el servidor.

## Arrancar

```bash
npm install          # solo la primera vez
npm run dev          # modo desarrollo → abrir http://localhost:5190
```

Para instalarlo en el servidor (http://gacenssv03/Acciones-Correctivas) sigue `DESPLIEGUE.md`.

## Usuarios iniciales (contraseña: la de `DEFAULT_PASSWORD` en `.env`)

| Usuario | Correo | Rol |
|---|---|---|
| Administrador SGI | admin@isp.local | Administrador (usuarios, correos, eliminar) |
| Jesús | jesus@isp.local | Aprobador final |
| Israel | israel@isp.local | Aprobador final |
| N. Valdez | nvaldez@isp.local | Aprobador (Verificador) |
| Participante Demo | participante@isp.local | Participante |

**Cambia los correos por los reales en *Usuarios*** (entra como admin) para que lleguen las notificaciones.
Las 2 CAPAs marcadas como DEMO se pueden eliminar desde su pantalla (botón de basura, solo admin).

## Correos
Configura SMTP en `.env` (ver `.env.example`). Mientras no esté configurado, los correos **no se envían**
pero quedan registrados en *Usuarios → Correos enviados* para revisar qué se habría mandado.

Correos automáticos:
- Al crear una CAPA → responsable.
- Al completar **Acciones de contención (F3)** o **Acciones de tratamiento (F4)** → cada responsable de las acciones.
- Al completar cada paso de la CAPA (F1-F2 a F5) o F4 del 5W+2H → verificador (N. Valdez).
- Al quedar **todo verificado** → aprobadores finales (Jesús e Israel). Si se rechaza → responsable, con el motivo.
- Al **aprobar / rechazar** la CAPA → responsable, equipo y verificador, con el comentario.
- Recordatorio diario de pasos vencidos: «Han pasado N días y no se ha llenado…».

## Tiempos (editar en `shared/flows.js`)
- **CAPA (38 días):** F1-F2 +3 · F3 Contención +3 · F4 Causa raíz +7 · F5 Plan de acción +14 · Verificación de F5 y cierre +14
- **5W+2H (28 días):** F1 Registro día 0 · F2 +7 · F3 5 porqués y F4 Tratamiento +7 · F5 Verificación y cierre +14

Las **fechas límite** de cada paso y la de cierre se calculan solas desde la emisión y **nadie las puede cambiar**.
La **fecha de contestación** la registra el sistema al completar el paso.

## Reglas de edición
- Un paso **completado ya no se modifica**, ni por su propio responsable. Solo el administrador puede reabrirlo (queda en el historial).
- El **registro** (datos de la no conformidad) ya no se modifica después de crearlo; solo el administrador lo puede corregir.
- Verificador y aprobadores solo consultan las CAPAs de otras personas. La verificación solo la marca el verificador.
- **Verificación (CAPA):** cada paso (F1-F2 a F5) se verifica al completarse; en F3 y F5, actividad por actividad. Rechazado lleva motivo y
  regresa el paso al responsable. El verificador tiene 14 días desde que se completa cada paso (`VERIF_DIAS`) y solo esa persona ve su fecha límite.
- Para **aprobar y cerrar** debe estar todo verificado. En el reporte firman: responsable (su nombre), verificador y aprobador final.
- Una CAPA **cerrada** es de solo lectura para todos; solo el administrador la puede reabrir.

## Clasificaciones (editar en `shared/flows.js`)
- **CAPA:** Queja de cliente · Hallazgo de auditoría (No conformidad mayor / menor) · Inspección de calidad · Incumplimiento de indicadores de desempeño
- **5W+2H:** Oportunidad de mejora · Observación

## Datos
- La información (usuarios, CAPAs, notificaciones, bitácora de correos) está en PostgreSQL, base `capa`.
  Respaldo: `pg_dump -U postgres -d capa -F c -f capa.backup`
- Los archivos adjuntos se guardan en `data/uploads` y las firmas en `data/firmas`; respalda también la carpeta `data`.
- Las firmas originales están en `firmas/`; las de `data/firmas` son copias sin la fecha de captura y con fondo transparente.
  Para cambiar o agregar firmas: *Usuarios → editar usuario → Firma*.
- `data/capa-sqlite-respaldo.db` es la base SQLite anterior, ya migrada (se puede borrar cuando quieras).
