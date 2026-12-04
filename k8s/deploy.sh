#!/usr/bin/env bash
# Deploys the Tool-Session Service and its dependencies to the current Kubernetes cluster.
# Usage: bash k8s/deploy.sh <image>      e.g.  bash k8s/deploy.sh tool-session-service:local
set -euo pipefail
IMAGE="${1:?usage: deploy.sh <image>}"
NS=rp-cloud-labs
cd "$(dirname "$0")/.."

kubectl apply -f k8s/00-namespace.yaml
kubectl apply -f k8s/10-config.yaml
kubectl apply -f k8s/20-postgres.yaml -f k8s/30-redis.yaml -f k8s/40-kafka.yaml
kubectl -n "$NS" rollout status deploy/postgres --timeout=180s
kubectl -n "$NS" rollout status deploy/redis --timeout=120s

# Database migrations (Flyway) from db/migration
kubectl -n "$NS" create configmap flyway-migrations --from-file=db/migration --dry-run=client -o yaml | kubectl apply -f -
kubectl -n "$NS" delete job flyway-migrate --ignore-not-found
kubectl apply -f k8s/50-flyway-job.yaml
kubectl -n "$NS" wait --for=condition=complete job/flyway-migrate --timeout=180s

kubectl -n "$NS" rollout status deploy/kafka --timeout=300s

# The application (new image => rolling update)
sed "s|IMAGE_PLACEHOLDER|${IMAGE}|" k8s/60-app.yaml | kubectl apply -f -
kubectl -n "$NS" rollout status deploy/tool-session-service --timeout=300s

kubectl -n "$NS" get pods -o wide
kubectl -n "$NS" get deploy,svc
