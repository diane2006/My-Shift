# My Shift
Organiza turnos rotativos y guarda tu cronograma semanal como PNG.

## Cuenta y privacidad
Autenticación gestionada por Supabase, con sesiones de servidor mediante cookies Secure, HttpOnly y SameSite. La contraseña no se conserva en la aplicación. Cada horario se guarda en PostgreSQL en una fila asociada al ID del usuario. RLS impide que otros usuarios vean o modifiquen una fila ajena. Los datos nuevos no se guardan en localStorage. Si una sesión expira mientras hay cambios pendientes, se conservan en memoria solo en la pestaña abierta hasta iniciar sesión con la misma cuenta o descartarlos. Cerrar la pestaña puede perder cambios no sincronizados. Los respaldos descargados contienen turnos privados y se deben guardar con cuidado. Los archivos PNG se pueden generar antes de que termine la sincronización; el estado de guardado confirma cuándo el historial llegó a la cuenta.

El acceso se valida en cada petición al servidor. Cambios en diferentes dispositivos se protegen con un número de revisión para evitar sobrescrituras. Los datos anteriores del navegador no se importan automáticamente; si hay cronogramas antiguos disponibles en el mismo navegador y dirección web, se muestra un aviso antes de guardar otro. Solo se copian si la persona confirma que le pertenecen y su cuenta no tiene horarios reales ni cambios en edición. Una semana vacía no impide importar. Los datos de otra dirección web, otro dispositivo o un ZIP abierto desde Descargas no aparecen automáticamente. El original se conserva. Los PNG del historial se regeneran a partir de los datos con la plantilla actual, no son archivos archivados.

## Configuración
Instala las dependencias (`npm ci`). Configura `MYSHIFT_SUPABASE_URL`, `MYSHIFT_SUPABASE_KEY` (clave pública/publishable, nunca service role), `MYSHIFT_ACCOUNT_MODE` y `MYSHIFT_SITE_URL` en Vercel. Ejecuta una vez `schema.sql` en el proyecto Supabase independiente. La modalidad de cuenta debe corresponder a la configuración de confirmación de registro. No publiques credenciales.

Antes de integrar una mejora, prueba la autenticación, cierre de sesión y aislamiento entre dos cuentas.

### Correo verificado y recuperación
Mantén Confirm email activado. Configura SMTP transaccional antes de abrir el registro al público.
En el proyecto Supabase, especifica la URL del sitio `https://my-shift-diane.vercel.app/` y configura las plantillas de confirmación y recuperación con rutas con fragmento: `{{ .SiteURL }}/verify.html#token_hash={{ .TokenHash }}` y `{{ .SiteURL }}/reset.html#token_hash={{ .TokenHash }}` respectivamente (sin barra doble). El navegador elimina el fragmento y envía el token por POST al servidor; Supabase valida el token y la nueva contraseña.
