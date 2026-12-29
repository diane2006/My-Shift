# My Shift
Organiza turnos rotativos y guarda tu cronograma semanal como PNG.

## Cuenta y privacidad
Autenticación gestionada por Supabase, con sesiones de servidor mediante cookies Secure, HttpOnly y SameSite. La contraseña no se conserva en la aplicación. Cada horario se guarda en PostgreSQL en una fila asociada al ID del usuario. RLS impide que otros usuarios vean o modifiquen una fila ajena. Los datos no se guardan en localStorage tras la actualización.

El acceso se valida en cada petición al servidor. Cambios en diferentes dispositivos se protegen con un número de revisión para evitar sobrescrituras. Los datos anteriores del navegador no se importan automáticamente; cada persona puede decidir si quiere copiarlos a su cuenta.

## Configuración
Instala las dependencias (`npm ci`). Configura `MYSHIFT_SUPABASE_URL`, `MYSHIFT_SUPABASE_KEY` (clave pública/publishable, nunca service role), `MYSHIFT_ACCOUNT_MODE` y `MYSHIFT_SITE_URL` en Vercel. Ejecuta una vez `schema.sql` en el proyecto Supabase independiente. La modalidad de cuenta debe corresponder a la configuración de confirmación de registro. No publiques credenciales.

Antes de integrar una mejora, prueba la autenticación, cierre de sesión y aislamiento entre dos cuentas.

### Correo verificado y recuperación
Mantén Confirm email activado. Configura SMTP transaccional antes de abrir el registro al público.
En el proyecto Supabase, especifica la URL del sitio `https://my-shift-diane.vercel.app/` y configura las plantillas de confirmación y recuperación con rutas con fragmento: `{{ .SiteURL }}/verify.html#token_hash={{ .TokenHash }}` y `{{ .SiteURL }}/reset.html#token_hash={{ .TokenHash }}` respectivamente (sin barra doble). El navegador elimina el fragmento y envía el token por POST al servidor; Supabase valida el token y la nueva contraseña.
