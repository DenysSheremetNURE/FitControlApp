# FitControl

Microservice system for meal planning and nutrition analytics.

| Part | Tech | Path |
|---|---|---|
| Frontend | Angular 22, Angular Material, nginx | `frontend/` |
| API gateway | ASP.NET + YARP, JWT validation | `gateway/` |
| Auth service | ASP.NET, PostgreSQL, RS256 JWT, JWKS | `services/auth/` |
| Meal planning | ASP.NET, PostgreSQL, outbox → RabbitMQ | `services/meal-planning/` |
| Analytics | Python (FastAPI), PostgreSQL, RabbitMQ consumer | `services/analytics-service/` |

## Run everything

```bash
cp .env.blueprint .env                 # replace every change_me
# RSA keys for the auth service go to services/auth/Keys (private_key.pem, public_key.pem); never commit them
docker compose -f docker-compose.blueprint.yml --env-file .env up --build
```

To run the same stack on Kubernetes (minikube or k3s), see [k8s/README.md](k8s/README.md).

Open http://localhost:8080. The gateway is the only entry point:

| Path | Goes to |
|---|---|
| `/api/auth/*` | auth service |
| `/api/meals/*` | meal planning (token required at the gateway) |
| `/api/analytics/*` | analytics, `/api` prefix removed (token required at the gateway) |
| `/playground/` | auth playground page served by the gateway itself |
| everything else | frontend (nginx) |

## Data flow

Meal planning stores every plan change together with an outbox message and publishes it to the
`fitcontrol.events` exchange (`meal-plan.updated` / `meal-plan.deleted`, see `services/analytics-service/EVENTS.md`).
Analytics keeps its own copy of plans and builds the plan-adherence report from it.

## Tests

```bash
dotnet test FitControl.slnx                         # auth + meal planning
cd services/analytics-service && pytest             # needs DATABASE_URL to a PostgreSQL
```
