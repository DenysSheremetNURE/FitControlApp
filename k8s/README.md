# FitControl on Kubernetes

The same stack as `docker-compose.blueprint.yml`, as Kubernetes manifests (Kustomize, built into `kubectl`).
Tested on minikube; the manifests are plain Kubernetes and also work on k3s.

| Folder | What | Objects |
|---|---|---|
| `shared/` | config, RabbitMQ, gateway, frontend | ConfigMap, StatefulSet, Deployments, NodePort Service |
| `auth/` | auth service and its PostgreSQL | Deployment, StatefulSet, NetworkPolicies |
| `meal-planning/` | meal planning service (2 replicas) and its PostgreSQL | Deployment, StatefulSet, NetworkPolicies |
| `analytics/` | analytics service and its PostgreSQL | Deployment, StatefulSet, NetworkPolicies |

Everything goes into the `fitcontrol` namespace. Service names are the same as in compose
(`auth-service`, `meal-planning-api`, `rabbitmq`, ...), so the URLs in the config do not change.

## How it maps from compose

| Compose | Kubernetes |
|---|---|
| service with `build:` | Deployment + Service, image `fitcontrol/<name>:dev` |
| database / RabbitMQ with a volume | StatefulSet + PersistentVolumeClaim (1 Gi) |
| `.env` passwords | Secret `fitcontrol-secrets`, created from `.env` |
| other `.env` values | ConfigMap `fitcontrol-config` (`shared/config.yaml`) |
| `services/auth/Keys` mount | Secret `auth-rsa-keys`, mounted read-only at `/run/keys` |
| `depends_on: service_healthy` | init container that waits for the database / broker, plus readiness probes |
| separate `*-db-net` networks | NetworkPolicies: a database accepts only its own service; services accept only the gateway |
| `ports: 8080:8080` on the gateway | NodePort 30080; the gateway stays the only entry point |

NetworkPolicies need a network plugin that enforces them: Calico on minikube (below); k3s enforces them out of the box.

## RSA keys

The auth service needs `private_key.pem` and `public_key.pem` in `services/auth/Keys`. Create them once, either way.
Never commit them.

**Option 1: terminal** (on Windows use Git Bash, from the repository root)

```bash
mkdir -p services/auth/Keys
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out services/auth/Keys/private_key.pem
openssl pkey -in services/auth/Keys/private_key.pem -pubout -out services/auth/Keys/public_key.pem
```

**Option 2: run the auth service** (needs the .NET 10 SDK, Docker and a filled `.env`)

```bash
docker compose --env-file .env -f services/auth/docker-compose.db.yml up -d
cd services/auth
dotnet user-secrets set "ConnectionStrings:DefaultConnection" "Host=localhost;Port=5433;Database=auth_db;Username=postgres;Password=<AUTH_DB_PASSWORD from .env>"
dotnet run --launch-profile http
```

Open http://localhost:5162/.well-known/jwks.json: the keys are created on the first request. Then stop the service with Ctrl+C.

## Run on minikube

Docker builds the images, Kubernetes runs them. The link between the two is the image name:
`image: fitcontrol/<name>:dev` is the same in `docker-compose.blueprint.yml` and in the manifests.

You need Docker, `minikube`, `kubectl`, and from the main README: `.env` and `services/auth/Keys/*.pem`.
Run everything from the repository root. The commands work in both PowerShell and bash.

```bash
# 1. Cluster (separate profile, Calico for NetworkPolicies)
minikube start -p fitcontrol --driver=docker --cni=calico --memory=6g --cpus=4

# 2. Build all images and load them into the cluster
docker compose -f docker-compose.blueprint.yml build
minikube -p fitcontrol image load fitcontrol/auth-service:dev fitcontrol/meal-planning-api:dev fitcontrol/analytics-service:dev fitcontrol/gateway:dev fitcontrol/frontend:dev

# 3. Namespace and secrets (never committed: they are made from local files)
kubectl apply -f k8s/namespace.yaml
kubectl -n fitcontrol create secret generic fitcontrol-secrets --from-env-file=.env
kubectl -n fitcontrol create secret generic auth-rsa-keys --from-file=services/auth/Keys/private_key.pem --from-file=services/auth/Keys/public_key.pem

# 4. Everything else
kubectl apply -k k8s
kubectl -n fitcontrol wait --for=condition=Ready pod --all --timeout=300s
```

On k3s, import the images instead of `minikube image load`:
`docker save fitcontrol/<name>:dev | sudo k3s ctr images import -`.

## Stop and start again

The images, secrets and data stay in the cluster, so steps 2-4 are not needed again.

```bash
minikube stop -p fitcontrol
minikube start -p fitcontrol
```

## Open it

```bash
kubectl -n fitcontrol port-forward svc/gateway 8080:8080     # app: http://localhost:8080
kubectl -n fitcontrol port-forward svc/rabbitmq 15672:15672  # RabbitMQ UI: http://localhost:15672
```

On k3s or a Linux host the gateway also answers at `http://<node-ip>:30080`, but browsers do not keep the
`Secure` refresh cookie over plain http there, so the session is lost on page reload. Use `localhost` for the app.

## After a code change

`kubectl apply` alone changes nothing, because the manifests are the same. Rebuild the image, load it and restart the pods:

```bash
docker compose -f docker-compose.blueprint.yml build gateway
minikube -p fitcontrol image load fitcontrol/gateway:dev
kubectl -n fitcontrol rollout restart deploy/gateway
```

After a change in the manifests only, `kubectl apply -k k8s` is enough.

## Useful commands

```bash
kubectl -n fitcontrol get pods                                   # state of everything
kubectl -n fitcontrol logs -f deploy/meal-planning-api           # "Published meal-plan.updated #N"
kubectl -n fitcontrol logs -f deploy/analytics-service           # the consumer side
kubectl -n fitcontrol scale deploy/meal-planning-api --replicas=3
kubectl -n fitcontrol rollout restart deploy/meal-planning-api   # rolling update, no downtime
kubectl -n fitcontrol delete pod <pod>                           # Kubernetes starts a new one
```

## Remove

```bash
kubectl delete namespace fitcontrol     # everything, including database volumes
minikube delete -p fitcontrol           # the whole cluster
```
