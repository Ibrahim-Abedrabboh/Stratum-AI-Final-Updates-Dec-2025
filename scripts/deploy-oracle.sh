#!/usr/bin/env bash
# =============================================================================
# Stratum AI - demo on an Oracle Cloud Always Free Arm server
# =============================================================================
# Run on the server, from the repository root:
#
#   ./scripts/deploy-oracle.sh init you@example.com  # create .env with secrets
#   ./scripts/deploy-oracle.sh tunnel                # save the tunnel token
#   ./scripts/deploy-oracle.sh deploy                # build and start
#   ./scripts/deploy-oracle.sh update                # dump, pull, rebuild
#   ./scripts/deploy-oracle.sh status | logs [svc] | backup | stop
#
# Guide: backend/docs/06-deploy/oracle-free-demo.md
# =============================================================================
set -euo pipefail
cd "$(dirname "$0")/.."

dc() {
    docker compose -f docker-compose.staging.yml -f docker-compose.oracle.yml \
        --profile tunnel "$@"
}

die() { echo "ERROR: $*" >&2; exit 1; }

require_env() {
    [ -f .env ] || die ".env not found. Run: $0 init <admin-email>"
}

init() {
    local email="${1:-}"
    [[ "$email" =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ ]] \
        || die "usage: $0 init <admin-email>"
    # Overwriting would discard PII_ENCRYPTION_KEY and orphan encrypted data.
    [ ! -e .env ] || die ".env already exists; refusing to overwrite it"

    local tmp line
    umask 077
    tmp="$(mktemp .env.tmp.XXXXXX)"
    while IFS= read -r line || [ -n "$line" ]; do
        case "$line" in
            SUPERADMIN_EMAIL=) printf '%s%s\n' "$line" "$email" ;;
            # Hex, because POSTGRES_PASSWORD is embedded in a connection URL.
            [A-Z]*=) printf '%s%s\n' "$line" "$(openssl rand -hex 32)" ;;
            *) printf '%s\n' "$line" ;;
        esac
    done < .env.oracle.template > "$tmp"
    mv "$tmp" .env
    echo "Created .env. Check the addresses at the top of it."
    echo "Admin password: grep SUPERADMIN_PASSWORD .env"
    echo "Copy .env to a password manager: it cannot be regenerated."
}

save_tunnel_token() {
    local token
    read -r -s -p "Paste the Cloudflare Tunnel token (input is hidden): " token
    echo
    [ -n "$token" ] || die "no token entered"
    (umask 077; printf 'TUNNEL_TOKEN=%s\n' "$token" > .env.tunnel)
    chmod 600 .env.tunnel
    echo "Saved to .env.tunnel"
}

start() {
    [ -s .env.tunnel ] || die ".env.tunnel not found. Run: $0 tunnel"
    # Built once and shared: api, worker and scheduler use the same image, and
    # three parallel builds would each train the ML models on a 12 GB server.
    dc build db
    dc build api
    if ! dc up -d --no-build --wait --wait-timeout 900; then
        dc ps
        dc logs --tail 60 api
        die "the stack did not become healthy"
    fi
    dc ps
}

backup() {
    mkdir -p backups
    chmod 700 backups
    local out
    out="backups/demo-$(date -u +%Y%m%d-%H%M%S).sql.gz"
    (umask 077; dc exec -T db sh -c \
        'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner' | gzip > "$out")
    gzip -t "$out"
    echo "Saved $out. Copy it off this server; Oracle can reclaim idle servers."
}

case "${1:-}" in
    init)   init "${2:-}" ;;
    tunnel) save_tunnel_token ;;
    deploy) require_env; start ;;
    update) require_env; backup; git pull --ff-only; start ;;
    status) require_env; dc ps ;;
    logs)   require_env; shift; dc logs --tail 100 -f "$@" ;;
    backup) require_env; backup ;;
    stop)   require_env; dc stop ;;
    *) die "usage: $0 {init <admin-email>|tunnel|deploy|update|status|logs [service]|backup|stop}" ;;
esac
