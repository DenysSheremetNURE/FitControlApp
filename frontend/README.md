# FitControl Web (Angular)

Browser frontend for FitControl. Angular 22 + Angular Material + Chart.js.

## Run locally

```bash
npm install
npm start          # http://localhost:4200
```

`npm start` uses `proxy.conf.json`: every `/api/*` request goes to the YARP gateway on `http://localhost:8080`.
Start the backend first (`docker compose -f docker-compose.blueprint.yml up` in the repo root).

## Docker

The image builds the app and serves it with nginx (SPA fallback included).
It is not exposed publicly: the gateway routes everything that is not `/api/*` to it (`frontend` route, `Order: 1000`).

## Backend contract used

All URLs are in `src/app/core/app-settings.ts`. Everything goes through the gateway under `/api`.

| Service | Calls |
|---|---|
| Auth | `POST /api/auth/register`, `/login`, `/refresh`, `/logout` → `{ accessToken, expiresAt }` + HttpOnly refresh cookie (`Path=/api/auth`) |
| Meal planning | `GET /api/meals/plans?date=`, `GET /api/meals/plans/{id}`, `POST /api/meals/plans`, `POST .../meals`, `POST/PUT/DELETE .../items/{itemId}`, `POST/DELETE .../consume`, `GET /api/meals/foods?search=`, `GET /api/meals/recipes?search=` |
| Analytics | `GET/PUT /api/analytics/goals/me`, `GET /api/analytics/reports/plan-adherence?date_from=&date_to=` (gateway strips `/api`) |

Analytics reports are built from `meal-plan.updated` events that meal-planning publishes to RabbitMQ,
so ticking an item as eaten shows up in analytics a second or two later.

## Structure

```
src/app/
├── core/       app settings, auth (service, interceptor, guards)
├── layout/     shell: top bar + sidebar
├── features/   auth (login/register), dashboard, meals (+ add/edit dialogs), analytics, profile
└── shared/     chart wrapper, date helpers
```
