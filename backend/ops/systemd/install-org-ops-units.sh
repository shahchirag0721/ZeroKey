#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: install-org-ops-units.sh [--unit-dir <path>] [--start]

Options:
  --unit-dir <path>   Target systemd unit directory (default: /etc/systemd/system)
  --start             Start/restart services immediately after install
  -h, --help          Show this help message
EOF
}

UNIT_DIR="/etc/systemd/system"
START_UNITS="false"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --unit-dir)
      UNIT_DIR="${2:-}"
      if [[ -z "$UNIT_DIR" ]]; then
        echo "ERROR: --unit-dir requires a value" >&2
        exit 1
      fi
      shift 2
      ;;
    --start)
      START_UNITS="true"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "ERROR: Unknown argument: $1" >&2
      usage
      exit 1
      ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

install -m 0644 "$SCRIPT_DIR/org-rotation-worker.service" "$UNIT_DIR/org-rotation-worker.service"
install -m 0644 "$SCRIPT_DIR/org-root-contract-backup.service" "$UNIT_DIR/org-root-contract-backup.service"
install -m 0644 "$SCRIPT_DIR/org-root-contract-backup.timer" "$UNIT_DIR/org-root-contract-backup.timer"

systemctl daemon-reload
systemctl enable org-rotation-worker.service
systemctl enable org-root-contract-backup.timer

if [[ "$START_UNITS" == "true" ]]; then
  systemctl restart org-rotation-worker.service
  systemctl restart org-root-contract-backup.timer
fi

echo "PASS: org ops systemd units installed to $UNIT_DIR"
echo "INFO: verify with:"
echo "  systemctl status org-rotation-worker.service"
echo "  systemctl status org-root-contract-backup.timer"
