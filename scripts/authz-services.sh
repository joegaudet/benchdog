#!/bin/sh
# Starts (or stops) the Authz test servers in Docker, with the images of the CI job
# "authz services". Then run: eval "$(sh scripts/authz-services.sh env)" && pnpm test:authz-services
set -eu
# The image names can change, for a network that cannot reach ghcr.io (Cerbos is also on Docker
# Hub as cerbos/cerbos).
cerbos_image="${BENCHDOG_CERBOS_IMAGE:-ghcr.io/cerbos/cerbos:0.58.0}"
oidc_image="${BENCHDOG_OIDC_IMAGE:-ghcr.io/navikt/mock-oauth2-server:7.0.2}"
root="$(cd "$(dirname "$0")/.." && pwd)"
case "${1:-start}" in
  start)
    mkdir -p "$root/packages/authz-cerbos/policies"
    docker run -d --rm --name benchdog-opa -p 18181:8181 openpolicyagent/opa:1.23.0 run --server --addr 0.0.0.0:8181
    docker run -d --rm --name benchdog-cerbos -p 13592:3592 -v "$root/packages/authz-cerbos/policies:/policies" "$cerbos_image" server --set=storage.disk.directory=/policies --set=storage.disk.watchForChanges=true
    docker run -d --rm --name benchdog-openfga -p 18080:8080 openfga/openfga:v1.23.0 run
    docker run -d --rm --name benchdog-oidc -p 18090:8080 "$oidc_image"
    ;;
  stop)
    docker rm -f benchdog-opa benchdog-cerbos benchdog-openfga benchdog-oidc
    ;;
  env)
    echo "export BENCHDOG_TEST_OPA_URL=http://127.0.0.1:18181"
    echo "export BENCHDOG_TEST_CERBOS_URL=http://127.0.0.1:13592"
    echo "export BENCHDOG_TEST_OPENFGA_URL=http://127.0.0.1:18080"
    echo "export BENCHDOG_TEST_OIDC_URL=http://127.0.0.1:18090"
    ;;
esac
