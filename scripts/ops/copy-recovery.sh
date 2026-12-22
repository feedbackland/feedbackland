#!/usr/bin/env bash
# Destination: a dedicated SSH alias with an existing private ~/feedbackland-backups.
set -euo pipefail
umask 077
if [[ $# != 2 || ! $2 =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]*$ ]]; then
  echo 'Usage: bash scripts/ops/copy-recovery.sh BUNDLE SSH_ALIAS' >&2
  exit 2
fi
bundle=$(realpath -e -- "$1")
name=$(basename "$bundle")
[[ "$name" =~ ^recovery-[0-9]{8}T[0-9]{6}Z-[a-zA-Z0-9]{8}\.tar\.age$ ]] ||
  { echo "Expected a dated encrypted recovery bundle." >&2; exit 1; }
cd "$(dirname "$bundle")"
checksum=$(sha256sum "$name")
[[ "$checksum" == "$(<"$name.sha256")" ]] || { echo "Local checksum mismatch." >&2; exit 1; }
alias_name=$2
options=(-o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=15)
if [[ -n ${RECOVERY_SSH_CONFIG:-} ]]; then options+=(-F "$RECOVERY_SSH_CONFIG"); fi
# A new destination per attempt also isolates interrupted transfers. Keep
# partial files out of the verified set even if checksum or transfer fails.
dir="feedbackland-backups/${name%.tar.age}"
ssh "${options[@]}" "$alias_name" "umask 077 && mkdir -- '$dir'"
scp "${options[@]}" "$name" "$alias_name:$dir/bundle.partial"
remote=$(ssh "${options[@]}" "$alias_name" "cd '$dir' && sha256sum < bundle.partial")
[[ "$remote" == "${checksum%% *}  -" ]] || { echo "Remote checksum mismatch." >&2; exit 1; }
ssh "${options[@]}" "$alias_name" "cd '$dir' && mv -- bundle.partial '$name'"
printf '%s  %s/%s\n' "${checksum%% *}" "$dir" "$name"
