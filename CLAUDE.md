# CLAUDE.md

Frontend de **COFAGU** — app de gestión de transporte de la Cooperativa
Agrícola Ganadera de Urdinarrain (H&S). SPA React que consume un backend REST
en Railway. Web app + PWA con push notifications. Toda la UI está en **español
(es-AR)**.

## Comandos

| Comando | Qué hace |
|---|---|
| `pnpm dev` | Vite dev server en `http://localhost:3000` (`strictPort`, no cambia de puerto) |
| `pnpm build` | `tsc -b && vite build` — el typecheck corre primero y **frena el build** ante cualquier error |
| `pnpm lint` | ESLint sobre todo el repo |
| `pnpm preview` | Sirve el `dist/` ya compilado |
| `pnpm exec playwright test` | Tests E2E de `tests/` (levanta su propio Vite en el puerto 3001) |

Antes de dar por terminado cualquier cambio: **`pnpm build` tiene que pasar limpio.**

## Tests E2E (obligatorio)

**Toda funcionalidad nueva o corregida debe sumar un test E2E en `tests/`
(Playwright, mockeando `**/api/**` con los helpers de `tests/utils.ts` — no
tocar el backend real desde estos tests) que la cubra.** Un cambio no está
terminado hasta que:
1. El test nuevo está escrito y **corrido localmente** (`pnpm exec playwright test <archivo>`)
   confirmando que pasa contra el código nuevo.
2. `pnpm exec playwright test` (suite completa, sin `tests/live/`) sigue pasando —
   sin regresiones.

Si al validar un cambio algo no funciona como se espera y la causa parece
estar del lado del backend (endpoint no filtra como debería, campo faltante
en la respuesta, tarifa mal resuelta, etc.), no lo des por bueno silenciosamente:
dejá un mensaje claro (qué endpoint, qué se esperaba recibir/filtrar, qué se
recibió en realidad) para pasarle al equipo de backend.

`tests/live/` es la excepción: corre contra el backend real (Railway) con
`pnpm test:live` y no se ejecuta en cada cambio; no es el lugar para los
tests de cobertura de una feature nueva salvo que se pida explícitamente.

## Stack

- **React 19** + **TypeScript** (strict), **Vite 8**, plugin `@vitejs/plugin-react`.
- **Tailwind CSS v4** vía `@tailwindcss/vite`. Sin `tailwind.config.js`: el tema
  se define en `src/index.css` con `@theme`.
- **react-router-dom v7** — todo el ruteo vive en `src/App.tsx`.
- **Zustand** (con `persist`) para estado global — `src/store/`.
- **react-hook-form** + **Zod** + `@hookform/resolvers` para formularios.
  Schemas en `src/schemas/`.
- **Axios** — cliente e interceptores en `src/api/axios.ts`, servicios en
  `src/api/services.ts`.
- **Firebase Cloud Messaging** para push (`src/firebase.ts`,
  `src/hooks/usePushNotifications.ts`, service worker en `public/`).
- **date-fns** para fechas.
- Deploy en **Vercel** (`vercel.json` reescribe todo a `index.html` para SPA).

## Arquitectura

### Ruteo y autorización (`src/App.tsx`)
- **Todas las rutas están en `App.tsx`**, no hay router anidado por feature.
- Patrón de cada ruta protegida:
  `token ? <AppLayout><RoleGate allowedRoles={[...]}><Page/></RoleGate></AppLayout> : <Navigate to="/login" />`.
- `AppLayout` (`src/components/layout/AppLayout.tsx`) es el chrome global:
  sidebar, header mobile, badge de notificaciones. El sidebar arma su menú
  según `user.role`.
- `RoleGate` (`src/components/RoleGate.tsx`) oculta contenido si el rol no está
  en `allowedRoles`; acepta `fallback`.
- La ruta `/` redirige según rol (PLAYERO→`/yard`, GAS_STATION→`/loads`,
  CONTROL_VIAJES→`/control-viajes`, TECHNICAL_CENTER→`/technical-center-search`,
  resto→Dashboard).
- Si `user.mustChangePassword`, `App` bloquea todo y renderiza
  `ChangePasswordPage`.

### Roles
`UserRole` (en `src/types/index.ts`):
`ADMIN | OPERATOR | EMPLOYEE | CARRIER | PLAYERO | GAS_STATION | LOGISTICS | TECHNICAL_CENTER | CONTROL_VIAJES`.
`useAuthStore` expone helpers: `isAdmin()`, `isStaff()`, `canWrite()`
(ADMIN/OPERATOR/LOGISTICS), etc. Usarlos en vez de comparar strings a mano.

### Auth y API
- `useAuthStore` persiste en `localStorage` bajo la clave **`auth-storage`**.
- El interceptor de request de Axios **lee `auth-storage` directo de
  `localStorage`** (no del store) para inyectar `Authorization: Bearer <token>`.
- El interceptor de response, ante un **401**, limpia `auth-storage` y redirige
  a `/login?error=...` con `window.location.href`.
- Todas las respuestas del backend vienen envueltas: `ApiResponse<T>` con la
  forma `{ data: T, message?: string }`. Los datos reales están en
  **`res.data.data`**.
- `src/api/services.ts` agrupa los endpoints por entidad: `authService`,
  `carrierService`, `driverService`, `truckService`, `loadService`,
  `carrierDocumentService`, `uploadService`, `groupService`, `invoiceService`,
  `notificationService`. Agregar endpoints nuevos al service correspondiente.

### Datos que se refrescan solos
`AUTO_REFRESH_INTERVAL_MS` en `src/config/constants.ts` + el hook
`useAutoRefresh` controlan el polling de fondo de las listas. Cambiar ese valor
único ajusta el intervalo en toda la app.

### Notificaciones push (FCM)
- **Cómo funciona del lado del front:** `usePushNotifications` (montado en
  `App.tsx`) pide permiso, registra `public/firebase-messaging-sw.js` (la
  versión de `importScripts` tiene que coincidir con `firebase` de
  `package.json`) y manda el token con `POST /users/fcm-token`. Cada vez que
  se abre la app con el permiso ya concedido **vuelve a mandar el token**.
  En foreground el mensaje se muestra como toast + suma al badge; en segundo
  plano lo muestra FCM (el SW solo dibuja a mano los mensajes *data-only*,
  para no duplicar). En iPhone solo anda con la app instalada en la pantalla
  de inicio.
- **Pendiente de backend (causa de "no suena / no llega", reportado 2026-10-13):**
  1. `User.fcmToken` es **un solo token por usuario** y `POST /users/fcm-token`
     lo pisa: solo recibe push el último dispositivo que abrió la app
     (celular vs. PC, varios choferes en la misma cuenta). Hace falta guardar
     un token por dispositivo y enviar a todos (`sendEachForMulticast`).
  2. El envío (`firebase.service.js`) no lleva prioridad: sin
     `android.priority: 'high'` / `webpush.headers.Urgency: 'high'` /
     `apns-priority: 10`, Android en reposo y los navegadores la demoran o
     descartan.
  3. Los tokens vencidos (`registration-token-not-registered`) no se borran.
  Hasta que eso esté, **no hay arreglo posible desde el front**: el front ya
  registra bien el token; el problema es cómo se guarda y se envía. No
  "parchearlo" del lado del cliente.

### Buscadores y filtros: la búsqueda la hace el backend
**Las listas vienen paginadas y la búsqueda es siempre server-side.** Un
buscador manda el término al backend (`?search=`, con debounce de ~300ms) y
muestra lo que devuelve. **Nunca** filtrar en el cliente una lista paginada:
solo se estaría filtrando la página actual, así que lo que el usuario busca
puede estar en otra página y el buscador parece roto.

- Si el endpoint todavía no soporta `?search=`, eso es trabajo de backend —
  pedirlo (ver la nota de "Tests E2E" sobre cómo reportarlo), no resolverlo
  con un filtro local.
- La paginación también es server-side: `Table` acepta
  `pagination={{ total, page, onPageChange }}` cuando la respuesta trae
  `pagination`.
- **Única excepción:** un endpoint que hoy devuelve la lista COMPLETA sin
  paginar (confirmado probando `page`/`limit` explícitos contra el backend
  real, no solo mirando la respuesta sin parámetros — un endpoint puede
  tener pinta de "trae todo" y en realidad cortar en silencio, como pasó
  con `/trucks`). Ahí no hay páginas escondidas donde buscar, así que
  filtrar en memoria es correcto y no hace falta nada del backend. Casos
  hoy: "Mis Camiones en este Viaje" (`LoadDetails`, sale de `applications`
  dentro de `GET /trips/:id`) y "Personal / Usuarios" (`UsersPage`,
  `GET /users` — confirmado 2026-12-22 que ignora `page`/`limit`/`search`/`role`,
  siempre devuelve todo; `CarriersPage` también lo usa para saber las cuentas
  de cada transportista). Si se agrega otro caso así, dejar el comentario
  explicando por qué no es server-side, igual que estos dos.
  ("Empresas Transportistas" era un caso así hasta 2026-12: `GET /carriers`
  ya pagina y busca de verdad, y `CarriersPage` es server-side.)
  **Esta excepción vence el día que el endpoint empiece a paginar de
  verdad** — si eso pasa, el filtro local hay que migrarlo a `?search=`
  server-side de inmediato (volver a esta regla), no dejarlo como está.

La parte visual (buscador pegado a su tabla, ancho, badge "Total: N") está en
la skill `ui-style`.

### Estructura de carpetas
```
src/
  api/         axios + services + getErrorMessage
  components/
    ui/        componentes atómicos reutilizables (Button, Input, Modal, Table, …)
    layout/    AppLayout
    carriers/  componentes de la feature transportistas
  config/      constantes globales
  hooks/       useAutoRefresh, useConfirm, useToast, usePushNotifications
  pages/       una vista por archivo; loads/ tiene su propio subárbol
  schemas/     schemas Zod de cada entidad
  store/       useAuthStore, useNotificationStore, useThemeStore
  types/       index.ts — todos los tipos del dominio
```

## Convenciones de código (obligatorias)

El `tsconfig` tiene `strict`, `verbatimModuleSyntax`, `erasableSyntaxOnly`,
`noUnusedLocals` y `noUnusedParameters`. En la práctica:

1. **Nada de `any`.** En `catch` usar `unknown` + `getErrorMessage(err, 'mensaje por defecto')`.
2. **Imports de tipos con `type`:** `import { type Load } from '../types'` o
   `import type { ... }`. Mezclar valor y tipo sin `type` rompe el build.
3. **Sin `enum`** ni parameter properties (`constructor(private x)`) — no son
   borrables. Para constantes tipo enum usar un objeto `as const`.
4. **Sin imports, variables ni parámetros sin usar** — el build falla con TS6133.
5. **Cleanup en `useEffect`:** patrón `let ignore = false` para evitar race
   conditions en fetches.
6. **Errores de formulario:** siempre vía `getErrorMessage` (`src/api/errorUtils.ts`),
   que además desarma los arrays de errores de Zod que devuelve el backend.
7. **Textos siempre en español (es-AR).** Fechas con `date-fns` o
   `new Date(x).toLocaleDateString('es-AR')`.
8. Componentes funcionales con `React.FC<Props>` e interface de props nombrada.

## Diseño / UI

El sistema de diseño (paleta verde oliva, tipografía, escala de radios y
sombras, dark mode, catálogo de componentes de `src/components/ui/`) está
documentado en **`.claude/skills/ui-style/SKILL.md`** y es la fuente autoritativa.
Se carga solo cuando se trabaja en UI.

> `FRONTEND-STRUCTURE.md` (en la raíz) está **desactualizado** en su sección de
> estética (menciona botones azules y `rounded-2xl/3xl`, que ya no aplican).
> Ante cualquier duda de estilo, mandar la skill `ui-style`.

## Variables de entorno

Ver `.env.example`. Todas con prefijo `VITE_`:
- `VITE_API_URL` — base del backend REST (Railway).
- `VITE_FIREBASE_*` — config de FCM, incluida `VITE_FIREBASE_VAPID_KEY` para
  push en web.
