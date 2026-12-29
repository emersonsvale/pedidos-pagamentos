#!/usr/bin/env sh
# Uso: infra/k8s/deploy.sh <local|production>
# Primeiro configuração e migração; a versão nova só sobe se a migração terminar bem.
set -eu
dir="$(dirname "$0")/overlays/$1"

kubectl delete job migrate --namespace pedidos --ignore-not-found
kubectl apply -k "$dir" --selector stage=setup
if ! kubectl wait job/migrate --namespace pedidos --for=condition=complete --timeout=300s; then
  kubectl logs job/migrate --namespace pedidos --tail=50
  exit 1
fi

kubectl apply -k "$dir"
kubectl rollout status deployment/api --namespace pedidos --timeout=300s
kubectl rollout status deployment/worker --namespace pedidos --timeout=300s
