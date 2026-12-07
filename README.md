# Martingala · Trading Capital

Registro de operaciones y calculadora de Martingala para trading binario, con comisión del
banco incluida en cada cálculo. Un solo usuario, datos en SQLite dentro del contenedor.

## Qué resuelve

- Dices cuánto tienes en la cuenta y la app calcula el monto exacto de cada paso.
- La comisión del banco (15 %, 18 %, 19 % o la que sea) entra en la fórmula: el monto del
  siguiente paso se calcula sobre lo que **realmente** ganas después de comisión.
- Dos estrategias: **solo recuperar** (al ganar quedas en cero) y **recuperar + ganar**
  (al ganar recuperas lo perdido y te llevas la semilla o el múltiplo que elijas).
- Tope de pasos ajustable (por defecto 10, hasta 30) y aviso cuando el saldo no alcanza.
- Historial completo: rondas, pasos, comisión pagada, saldo resultante y exportación.

## Modelo de cálculo

Todo se maneja en centavos enteros.

```
ganancia bruta = stake × payout%
comisión       = comisión% × (ganancia bruta | stake)
neto ganado    = ganancia bruta − comisión
pérdida        = stake
```

El paso siguiente cubre la pérdida acumulada más la meta, dividida por el neto que deja
cada unidad arriesgada:

```
stake_n = (pérdidas + meta) / (payout × (1 − comisión))
```

Con 18 % de comisión y payout 100 %, cada unidad perdida exige ≈ 1,22 unidades de stake.
Por eso el segundo paso no es 2× sino ≈ 2,44×, y 10 pasos con semilla de $1 piden ≈ $2.612.

## Stack

- Node 24 (`node:sqlite`, sin dependencias nativas) + Express 5.
- React 19 + Vite 7, CSS propio (sin framework).
- Autenticación por contraseña (`APP_PASSWORD`) con cookie firmada HMAC.
- SQLite en `DATA_DIR` (por defecto `/data` en Docker) → volumen persistente.

## Desarrollo

```bash
npm install
npm run build
APP_PASSWORD=demo1234 npm start   # http://localhost:3000
```

Pruebas (motor + API):

```bash
npm test
```

## Variables de entorno

| Variable | Requerida | Descripción |
|---|---|---|
| `APP_PASSWORD` | sí | Contraseña de acceso. Si falta en producción se genera una temporal. |
| `SESSION_SECRET` | no | Clave para firmar la cookie. Se deriva de `APP_PASSWORD` si no existe. |
| `PORT` | no | Puerto interno (3000 por defecto). |
| `DATA_DIR` | no | Carpeta de la base (`/data` por defecto). |

## API

| Método | Ruta | Uso |
|---|---|---|
| `GET` | `/healthz` | Estado del servicio y de la base. |
| `GET` | `/api/session` | Si hay sesión y si falta configuración inicial. |
| `POST` | `/api/login` | Abre sesión. |
| `GET` | `/api/state` | Configuración, ronda abierta, escalera y estadísticas. |
| `POST` | `/api/setup` | Configuración inicial. |
| `PATCH` | `/api/settings` | Cambia semilla, comisión, payout, modo y pasos. |
| `POST` | `/api/balance` | Fija el saldo o registra un depósito/retiro. |
| `POST` | `/api/operations` | Registra `win` o `loss` (monto opcional). |
| `DELETE` | `/api/operations/last` | Deshace la última operación. |
| `POST` | `/api/rounds/close` | Cierra la ronda abierta. |
| `GET` | `/api/rounds` | Historial paginado. |
| `GET` | `/api/export.csv` · `/api/export.json` | Exportaciones. |

## Despliegue

`Dockerfile` multi-stage: compila el frontend y corre Node como usuario `node`.
Pensado para Dokploy con volumen en `/data`, puerto interno 3000 y dominio con Let's Encrypt.
