#!/bin/sh
# Linux amd64 CI. Check tool and schema bytes before using them on the checkout.
set -eu
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
node scripts/e2e/deployment-contracts.mjs "$dir"
for path in ci/*.sh; do bash -n "$path"; done
node scripts/e2e/release-contracts.mjs
node scripts/e2e/widget-provenance.mjs
node scripts/e2e/release-layout.mjs
node scripts/e2e/pr10-release.mjs
node --conditions=react-server --import tsx scripts/e2e/p13-operator-contracts.ts
node scripts/e2e/release-progression.mjs
node --import tsx scripts/gen-wrappers.ts --check
node --import tsx ci/check-wrappers.mjs
download() {
  curl -fsSL --retry 3 --max-time 60 "$1" -o "$dir/$2"
  printf '%s  %s\n' "$3" "$dir/$2" | sha256sum -c -
}
download https://github.com/yannh/kubeconform/releases/download/v0.8.0/kubeconform-linux-amd64.tar.gz kube.tar.gz 9bc2bffbf71f261128533edaf912153948b7ff238f9a531ae6d34466ec287883
tar -xzf "$dir/kube.tar.gz" -C "$dir" kubeconform
schemas=https://raw.githubusercontent.com/yannh/kubernetes-json-schema/d1c4696e4196b30341bd6831f1eaead0585ce936/v1.34.0-standalone-strict
download "$schemas/deployment-apps-v1.json" deployment-apps-v1.json 92b7a333a49124f5300095d3e7786ca2038b7d6e602c309f73e90631377e4b0a
download "$schemas/service-v1.json" service-v1.json 8bf019854daed511e7c174896a898173fa65d88ec5937c687a37303d4cc9351b
download "$schemas/ingress-networking-v1.json" ingress-networking-v1.json 4e0f63ad84c2bf22565e489d1f4b885ddaa9f6bf7cff1ddd562553760afe4d79
"$dir/kubeconform" -strict -summary -kubernetes-version 1.34.0 \
  -schema-location "$dir/{{.ResourceKind}}{{.KindSuffix}}.json" \
  deploy/kubernetes.yaml deploy/kubernetes-ingress.yaml "$dir/amd64.yaml" "$dir/arm64.yaml"
