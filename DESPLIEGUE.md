# Despliegue del Sistema de Acciones Correctivas (CAPA) en IIS (GACENSSV03)

Dirección final: **http://gacenssv03/Acciones-Correctivas**

Es el mismo camino que Infraestructura: código por GitHub, base en PostgreSQL y Node.js detrás de IIS.

| Dato | Valor |
|---|---|
| Carpeta en el servidor | `D:\Aplicaciones\wwwroot\Acciones-Correctivas` |
| Alias en IIS y Application Pool | `Acciones-Correctivas` |
| Base de datos | `capa` |

> Si algún día cambia el nombre `Acciones-Correctivas`, hay que cambiarlo en: `vite.config.js` (`PREFIJO_IIS`),
> `web.config`, `.env` del servidor (`APP_URL`) y el alias en IIS.

**Requisitos en el servidor:** Node.js 24, IIS con HttpPlatformHandler v1.2, Git y PostgreSQL. Son los mismos que usa Infraestructura.

---

## Parte 1 — Subir el código a GitHub (en la laptop)

1. En GitHub crea un repositorio **privado** y vacío llamado `Acciones-Correctivas` (sin README ni .gitignore).
2. En PowerShell:

   ```powershell
   cd C:\Users\frida.arroyo\Documents\ProgramasISP\CAPA
   git remote add origin https://github.com/frid-a2240/Acciones-Correctivas.git
   git push -u origin main
   ```

No se suben las firmas, los adjuntos, los respaldos ni el `.env`.

---

## Parte 2 — Crear la base en el servidor (pgAdmin)

1. Abre pgAdmin **en el servidor** y conéctate.
2. Clic derecho en **Databases → Create → Database…**
3. En *Database* escribe `capa` (en minúsculas) y guarda.

Eso es todo: **no se importa nada**. Las tablas y los 5 usuarios iniciales se crean solos la primera vez que abre el
sistema, sin CAPAs de prueba y con folios desde 001.

---

## Parte 3 — Instalar en el servidor

Todo en **PowerShell como Administrador**.

### 3.1 Traer el código y compilar

```powershell
cd D:\Aplicaciones\wwwroot
git clone https://github.com/frid-a2240/Acciones-Correctivas.git Acciones-Correctivas
cd Acciones-Correctivas
npm ci
npm run build
mkdir logs
mkdir data\firmas
```

### 3.2 Copiar las firmas

Por Remote Desktop, copia los 3 archivos de la laptop
`C:\Users\frida.arroyo\Documents\ProgramasISP\CAPA\data\firmas` a
`D:\Aplicaciones\wwwroot\Acciones-Correctivas\data\firmas`.

Usa los de `data\firmas`, no los de la carpeta `firmas` (esos son los originales sin recortar).

### 3.3 Crear el `.env`

```powershell
copy despliegue\env.servidor.ejemplo .env
notepad .env
```

Llena estos dos datos:

- `DATABASE_URL`: la contraseña del PostgreSQL **del servidor**.
- `DEFAULT_PASSWORD`: la contraseña inicial de los usuarios. Ponla **antes** de abrir el sistema por primera vez.

### 3.4 `web.config`

```powershell
copy despliegue\web.config .
(Get-Command node).Source
```

Si el segundo comando no dice `C:\Program Files\nodejs\node.exe`, corrige `processPath` en `web.config`.

`processesPerApplication` debe quedarse en **1**; con más, los recordatorios se mandarían repetidos.

### 3.5 IIS

```powershell
Import-Module WebAdministration
New-WebAppPool -Name "Acciones-Correctivas"
Set-ItemProperty "IIS:\AppPools\Acciones-Correctivas" managedRuntimeVersion ""
Set-ItemProperty "IIS:\AppPools\Acciones-Correctivas" processModel.idleTimeout "00:00:00"
New-WebApplication -Site "Default Web Site" -Name "Acciones-Correctivas" -PhysicalPath "D:\Aplicaciones\wwwroot\Acciones-Correctivas" -ApplicationPool "Acciones-Correctivas"
```

El `idleTimeout` en 0 evita que IIS apague el sistema cuando nadie lo usa; así siguen saliendo los recordatorios.

También se puede hacer desde el Administrador de IIS: Application Pool *No Managed Code* → Default Web Site →
Add Application.

### 3.6 Permisos

```powershell
icacls "D:\Aplicaciones\wwwroot\Acciones-Correctivas" /grant "IIS AppPool\Acciones-Correctivas:(OI)(CI)F" /T
icacls "C:\Program Files\nodejs" /grant "IIS AppPool\Acciones-Correctivas:(OI)(CI)RX" /T
```

### 3.7 Probar

```powershell
Restart-WebAppPool "Acciones-Correctivas"
```

Esto reinicia **solo** este sistema (`iisreset` reiniciaría todos).

1. **http://gacenssv03/Acciones-Correctivas/api/health** debe mostrar `{"ok":true}`.
2. **http://gacenssv03/Acciones-Correctivas** debe mostrar el login.
3. Entra con `admin@isp.local` y la contraseña de `DEFAULT_PASSWORD`.
4. En *Usuarios* pon los correos reales y revisa que aparezcan las 3 firmas. En el menú de tu usuario, cambia la contraseña.

---

## Parte 4 — Actualizar después

**En la laptop**

```powershell
git add .
git commit -m "qué cambiaste"
git push
```

**En el servidor**

```powershell
cd D:\Aplicaciones\wwwroot\Acciones-Correctivas
git pull
npm ci
npm run build
Restart-WebAppPool "Acciones-Correctivas"
```

La base se ajusta sola al arrancar. Si cambió `despliegue\web.config`, vuelve a copiarlo antes de reiniciar.

**Respaldo:** la base `capa` (pgAdmin → Backup) y la carpeta `data` (adjuntos y firmas).

---

## Usuarios reales y correo (la primera vez que se actualice con esto)

Además del `git pull`, `npm ci` y `npm run build` de la Parte 4:

1. **Correo:** en el `.env` del servidor llena las líneas `SMTP_*` como vienen en `despliegue\env.servidor.ejemplo`.
   `SMTP_PASS` es la misma contraseña de aplicación que `SMTP_PASSWORD` del `.env` de Infraestructura del servidor.
2. **Lista de usuarios:** copia por Remote Desktop el archivo de la laptop
   `C:\Users\frida.arroyo\Documents\ProgramasISP\CAPA\data\usuarios-iniciales.json` a
   `D:\Aplicaciones\wwwroot\Acciones-Correctivas\data\`. **No lo subas a git:** trae datos de los empleados.
3. Reinicia el sistema (crea las columnas nuevas) y carga los usuarios:
   ```powershell
   Restart-WebAppPool "Acciones-Correctivas"
   cd D:\Aplicaciones\wwwroot\Acciones-Correctivas
   node server\importar-usuarios.js
   ```
   Debe decir algo como *Nuevos: 260 · Convertidos de prueba: 3 · Borrados de prueba: 2*.
4. Entra con `admin.isp` y revisa *Usuarios*.

---

## Problemas comunes

| Qué pasa | Qué revisar |
|---|---|
| 502 y `logs` vacía | Alguna ruta de `web.config` no existe |
| 502 con log | `Get-Content logs\*.log -Tail 50`. Casi siempre es la contraseña en `.env` o que falta la base `capa` |
| 500.19 (0x80070021) | `C:\Windows\System32\inetsrv\appcmd.exe unlock config -section:system.webServer/handlers` |
| 502.3 Access denied | Repite los permisos del paso 3.6 |
| La página sale en blanco | Falta `npm run build`, o el alias de IIS no es `Acciones-Correctivas` |
| Los correos abren localhost | Falta `APP_URL` en `.env` |
| No aparecen las firmas | Copia los archivos (3.2) y reinicia el pool |
