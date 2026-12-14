#!/bin/sh
# Fetches install.sh from abcubed3/okf at an immutable commit SHA, verifies its
# SHA-256 digest and POSIX shell syntax (sh -n), and atomically writes it to
# OUTPUT_PATH (default: public/install.sh).

set -eu

OKF_REPO="${OKF_REPO:-abcubed3/okf}"
OKF_REF="${OKF_REF:-main}"
OKF_SHA="${OKF_SHA:-}"
OKF_SHA256="${OKF_SHA256:-}"
REQUIRE_PINNED="${REQUIRE_PINNED:-0}"
OUTPUT_PATH="${OUTPUT_PATH:-public/install.sh}"
GITHUB_API_BASE="${GITHUB_API_BASE:-https://api.github.com}"
GITHUB_RAW_BASE="${GITHUB_RAW_BASE:-https://raw.githubusercontent.com}"

fail() {
  echo "ERROR: $1" >&2
  exit 1
}

WORK_DIR=$(mktemp -d)
clean_up() {
  rm -rf "${WORK_DIR}"
}
trap clean_up EXIT INT TERM

compute_sha256() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print tolower($1)}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{print tolower($1)}'
  elif command -v openssl >/dev/null 2>&1; then
    openssl dgst -sha256 "$1" | awk '{print tolower($NF)}'
  else
    fail "No SHA-256 verification tool found (sha256sum, shasum, or openssl required)."
  fi
}

api_get() {
  url="$1"
  out="$2"
  if [ -n "${GITHUB_TOKEN:-}" ]; then
    curl -fsSL \
      -H "Accept: application/vnd.github+json" \
      -H "Authorization: Bearer ${GITHUB_TOKEN}" \
      -H "X-GitHub-Api-Version: 2022-11-28" \
      -o "${out}" \
      "${url}"
  else
    curl -fsSL \
      -H "Accept: application/vnd.github+json" \
      -H "X-GitHub-Api-Version: 2022-11-28" \
      -o "${out}" \
      "${url}"
  fi
}

extract_commit_sha() {
  json_file="$1"
  if command -v jq >/dev/null 2>&1; then
    jq -r '.sha // empty' "${json_file}"
  elif command -v python3 >/dev/null 2>&1; then
    python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(d.get("sha") or "")' "${json_file}"
  else
    fail "Either jq or python3 is required to parse GitHub API responses."
  fi
}

decode_contents_file() {
  json_file="$1"
  out_file="$2"
  if command -v python3 >/dev/null 2>&1; then
    python3 -c '
import base64, json, sys
with open(sys.argv[1], "r", encoding="utf-8") as f:
    data = json.load(f)
content = data.get("content")
if not content:
    sys.exit(1)
raw = base64.b64decode(content)
with open(sys.argv[2], "wb") as out:
    out.write(raw)
' "${json_file}" "${out_file}"
  elif command -v jq >/dev/null 2>&1 && command -v base64 >/dev/null 2>&1; then
    jq -r '.content // empty' "${json_file}" | tr -d '\n' | base64 -d > "${out_file}"
    [ -s "${out_file}" ]
  else
    fail "Either python3 or jq+base64 is required to decode GitHub Contents API responses."
  fi
}

validate_sha() {
  val="$1"
  case "${val}" in
    *[!0-9a-fA-F]*|"")
      fail "Invalid commit SHA '${val}': expected 40 hexadecimal characters."
      ;;
  esac
  if [ "${#val}" -ne 40 ]; then
    fail "Invalid commit SHA '${val}': expected 40 hexadecimal characters."
  fi
}

validate_sha256() {
  val="$1"
  case "${val}" in
    *[!0-9a-fA-F]*|"")
      fail "Invalid SHA-256 digest '${val}': expected 64 hexadecimal characters."
      ;;
  esac
  if [ "${#val}" -ne 64 ]; then
    fail "Invalid SHA-256 digest '${val}': expected 64 hexadecimal characters."
  fi
}

if [ "${REQUIRE_PINNED}" = "1" ]; then
  [ -n "${OKF_SHA}" ] || fail "OKF_SHA is required when REQUIRE_PINNED=1."
  [ -n "${OKF_SHA256}" ] || fail "OKF_SHA256 is required when REQUIRE_PINNED=1."
fi

if [ -z "${OKF_SHA}" ]; then
  COMMIT_JSON="${WORK_DIR}/commit.json"
  echo "Resolving latest ${OKF_REPO}@${OKF_REF} commit SHA..."
  api_get "${GITHUB_API_BASE}/repos/${OKF_REPO}/commits/${OKF_REF}" "${COMMIT_JSON}" \
    || fail "Failed to resolve latest commit SHA for ${OKF_REPO}@${OKF_REF}."
  OKF_SHA=$(extract_commit_sha "${COMMIT_JSON}")
  [ -n "${OKF_SHA}" ] || fail "GitHub API response did not contain a commit SHA for ${OKF_REPO}@${OKF_REF}."
fi

validate_sha "${OKF_SHA}"

if [ -z "${OKF_SHA256}" ]; then
  CONTENTS_JSON="${WORK_DIR}/contents.json"
  API_DECODED="${WORK_DIR}/api_install.sh"
  echo "Fetching expected SHA-256 for ${OKF_REPO}/install.sh@${OKF_SHA} via GitHub Contents API..."
  api_get "${GITHUB_API_BASE}/repos/${OKF_REPO}/contents/install.sh?ref=${OKF_SHA}" "${CONTENTS_JSON}" \
    || fail "Failed to fetch install.sh metadata for ${OKF_REPO}@${OKF_SHA}."
  decode_contents_file "${CONTENTS_JSON}" "${API_DECODED}" \
    || fail "Failed to decode install.sh content from GitHub Contents API response."
  OKF_SHA256=$(compute_sha256 "${API_DECODED}")
fi

validate_sha256 "${OKF_SHA256}"
EXPECTED_SHA256=$(printf '%s' "${OKF_SHA256}" | tr '[:upper:]' '[:lower:]')

RAW_URL="${GITHUB_RAW_BASE}/${OKF_REPO}/${OKF_SHA}/install.sh"
TMP_INSTALL="${WORK_DIR}/install.sh"

echo "Downloading ${RAW_URL}..."
curl -fsSL -o "${TMP_INSTALL}" "${RAW_URL}" \
  || fail "Failed to download ${RAW_URL}."

ACTUAL_SHA256=$(compute_sha256 "${TMP_INSTALL}")
if [ "${ACTUAL_SHA256}" != "${EXPECTED_SHA256}" ]; then
  fail "SHA-256 mismatch for ${RAW_URL}: expected ${EXPECTED_SHA256}, got ${ACTUAL_SHA256}."
fi

echo "Verified SHA-256 (${ACTUAL_SHA256}) for ${OKF_REPO}@${OKF_SHA}."

if ! sh -n "${TMP_INSTALL}"; then
  fail "Shell syntax check (sh -n) failed for ${RAW_URL}."
fi

echo "Verified POSIX shell syntax (sh -n)."

OUTPUT_DIR=$(dirname -- "${OUTPUT_PATH}")
mkdir -p "${OUTPUT_DIR}"
chmod 644 "${TMP_INSTALL}"
mv -f "${TMP_INSTALL}" "${OUTPUT_PATH}"

echo "Wrote verified installer to ${OUTPUT_PATH}."
