# ISP · Sistema de Acciones Correctivas / Acciones Preventivas (CAPA)

React (Vite) + Node/Express + PostgreSQL local (base `capa` en `localhost:5432`, conexión en `DATABASE_URL` del `.env`).
Las tablas se crean solas al arrancar el servidor.

## Arrancar

```bash
npm install          # solo la primera vez
npm run dev          # modo desarrollo → abrir http://localhost:5190
```

Para instalarlo en el servidor (http://gacenssv03/Acciones-Correctivas) sigue `DESPLIEGUE.md`.

## Usuarios
- **Empleados:** entran con su **número de control** y la contraseña inicial `isp2026` (`DEFAULT_PASSWORD`).
  En su **primer ingreso** el sistema los obliga a crear su propia contraseña (mínimo 8 caracteres) y a registrar su
  correo; hasta terminar no pueden usar nada más.
- **Especiales:** `admin.isp` (administrador), `n.valdez` (verificador), `j.samaniego` e `i.mojica` (aprobadores
  finales), con la contraseña que se les dio. También registran su correo al entrar por primera vez.
- **Carga de la lista de empleados:** `node server/importar-usuarios.js` lee `data/usuarios-iniciales.json`
  (sale de `empleados_activos.xlsx`; ninguno de los dos va a git porque traen datos personales). Se puede volver a
  correr: agrega a los nuevos y actualiza nombre / departamento / puesto, sin tocar contraseñas ni correos.
- **¿Olvidaste tu contraseña?** En el login: usuario o correo → código de 6 dígitos por correo (15 min, 5 intentos).
- **Administrador → Usuarios:** buscador, quién ya entró / no ha entrado / registro incompleto, último acceso,
  editar, desactivar y **restablecer contraseña** (vuelve a `isp2026` y al entrar la debe cambiar).
- Al emitir una CAPA, al elegir al **responsable** se llenan solos su correo, departamento y puesto. Si aún no
  registra su correo, se le agrega solo cuando lo registre.
- Contraseñas guardadas cifradas (scrypt). El login se bloquea unos minutos tras 10 intentos fallidos.
- **Sesión:** vive solo en la pestaña (al cerrarla se pierde); si sale de la página sin cerrar sesión y regresa
  (flecha atrás / adelante o escribiendo la dirección) pide entrar de nuevo; F5 no la cierra. Se cierra sola tras
  60 min sin usar el sistema (`SESION_INACTIVA_MIN`; la campanita no cuenta como actividad).

## Correos
Salen de la cuenta de Gmail **isp.amayacuriel@gmail.com** (la misma de Infraestructura), configurada en `.env`.
Si se quita esa configuración, los correos **no se envían**
pero quedan registrados en *Usuarios → Correos enviados* para revisar qué se habría mandado.

Correos automáticos:
- Al crear una CAPA → responsable.
- Al completar **Acciones de contención (F3)** o **Acciones de tratamiento (F4)** → cada responsable de las acciones.
- Al completar cada paso de la CAPA (F1-F2 a F5) o F4 del 5W+2H → verificador (N. Valdez).
- Al quedar **todo verificado** → aprobadores finales (Jesús e Israel). Si se rechaza → responsable, con el motivo.
- Al **aprobar / rechazar** la CAPA → responsable, equipo y verificador, con el comentario.
- Recordatorio diario de pasos vencidos: «Han pasado N días y no se ha llenado…».

## Tiempos (editar en `shared/flows.js`)
- **CAPA (38 días estimados):** F1-F2 y F3 Contención: día 3 · F4 Causa raíz: 7 días (día 10) · F5 Plan de acción: 14 días (día 24)
  · Verificación: 12 días (`VERIF_DIAS`); en F3 Contención solo 3 días (`verifDias`) · Aprobación y cierre: 2 días
  (`APROB_DIAS`) después de que se verifica todo.
  - El «Límite de cierre» del encabezado es de toda la CAPA (igual en todas las fases) y es **fijo: emisión + 38 días**
    (ya con los 2 de aprobación). Solo se recorre si una acción de F5 tiene fecha posterior y ya no alcanza.
    Los 2 días de Jesús e Israel se ven en el paso «Cierre» (2 días después de que se verifica todo).
  - Al completar F4, el «Problema / No conformidad a analizar» queda fijo (ya no cambia aunque se modifique F1-F2).
  - Si una acción de F5 tiene fecha posterior a su fecha límite, la fecha límite de F5 se recorre a esa fecha (no sale vencido).
  - Los días del verificador cuentan desde la **fecha límite del paso**; si el paso se completó después, o alguna acción tiene
    fecha posterior (ej. espera de material hasta el 2-ene), desde esa fecha más tardía.
  - La fecha límite de cierre de la CAPA se recalcula sola con ese avance.
- **5W+2H (28 días):** F1 Registro día 0 · F2 +7 · F3 5 porqués y F4 Tratamiento +7 · F5 Verificación y cierre +14

Las **fechas límite** de cada paso se calculan solas desde la emisión (la de cierre de la CAPA, con la verificación) y **nadie las puede cambiar**.
La **fecha de contestación** la registra el sistema al completar el paso.

## Reglas de edición
- **Solo el verificador (Nadia) y los aprobadores finales (Jesús e Israel) emiten CAPAs y 5W+2H** (`CREAN_CAPAS` en
  `shared/flows.js`). Los participantes no tienen el botón «Nueva»: la CAPA les llega con la emisión ya hecha.
- Al emitir, el **responsable se elige de la lista de usuarios** y el servidor toma de su cuenta nombre, correo,
  departamento y puesto.
- **Las fases las llena solo el responsable** (aunque otra persona la haya emitido). Para los demás es de consulta.
- **Cada participante ve solo las suyas:** donde es responsable, o donde aparece en el equipo o en una acción (de consulta).
  Verificador, aprobadores y administrador ven todas. Se filtra en el servidor (`puedeVer`).
- Un paso **completado ya no se modifica**, ni por su propio responsable. Solo el administrador puede reabrirlo (queda en el historial).
- El **registro** (datos de la no conformidad) ya no se modifica después de crearlo; solo el administrador lo puede corregir.
- La verificación solo la marca el verificador; la aprobación final, los aprobadores finales.
- **Verificación (CAPA):** cada paso (F1-F2 a F5) se verifica al completarse; en F3 y F5, actividad por actividad. Rechazado lleva motivo y
  regresa el paso al responsable. Solo F5 (acciones correctivas y preventivas) lleva evidencia de la verificación; los demás pasos solo se marcan. Solo el verificador ve su fecha límite.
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
