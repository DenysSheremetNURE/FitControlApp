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

## Run on minikube

From the repository root, with `.env` and `services/auth/Keys/*.pem` in place (see the main README).

```bash
# 1. Cluster (separate profile, Calico for NetworkPolicies)
minikube start -p fitcontrol --driver=docker --cni=calico --memory=6g --cpus=4

# 2. Images: build them and load them into the cluster
for s in auth-service:services/auth meal-planning-api:services/meal-planning \
         analytics-service:services/analytics-service gateway:gateway frontend:frontend; do
  docker build -t fitcontrol/${s%%:*}:dev ${s#*:}
  minikube -p fitcontrol image load fitcontrol/${s%%:*}:dev
done

# 3. Namespace and secrets (never committed: they are made from local files)
kubectl apply -f k8s/namespace.yaml
kubectl -n fitcontrol create secret generic fitcontrol-secrets --from-env-file=.env
kubectl -n fitcontrol create secret generic auth-rsa-keys \
  --from-file=services/auth/Keys/private_key.pem --from-file=services/auth/Keys/public_key.pem

# 4. Everything else
kubectl apply -k k8s
kubectl -n fitcontrol wait --for=condition=Ready pod --all --timeout=300s
```

On k3s, import the images instead of step 2's `minikube image load`:
`docker save fitcontrol/<name>:dev | sudo k3s ctr images import -`.

## Open it

```bash
kubectl -n fitcontrol port-forward svc/gateway 8080:8080     # app: http://localhost:8080
kubectl -n fitcontrol port-forward svc/rabbitmq 15672:15672  # RabbitMQ UI: http://localhost:15672
```

On k3s or a Linux host the gateway is also reachable at `http://<node-ip>:30080`.

## Useful commands

```bash
kubectl -n fitcontrol get pods                                   # state of everything
kubectl -n fitcontrol logs -f deploy/meal-planning-api           # "Published meal-plan.updated #N"
kubectl -n fitcontrol logs -f deploy/analytics-service           # the consumer side
kubectl -n fitcontrol scale deploy/meal-planning-api --replicas=3
kubectl -n fitcontrol rollout restart deploy/meal-planning-api   # rolling update, no downtime
kubectl -n fitcontrol delete pod <pod>                           # Kubernetes starts a new one
```

After rebuilding an image with the same tag, load it again and run `rollout restart` for that Deployment.

## Remove

```bash
kubectl delete namespace fitcontrol     # everything, including database volumes
minikube delete -p fitcontrol           # the whole cluster
```
