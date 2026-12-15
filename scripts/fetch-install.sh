#!/usr/bin/env bash
# Fetches install.sh from abcubed3/okf at an immutable commit SHA pinned in
# installer.lock (or explicitly supplied via OKF_SHA + OKF_SHA256), verifies
# its SHA-256 checksum with sha256sum -c and POSIX shell syntax (sh -n), and
# atomically writes it to OUTPUT_PATH (default: public/install.sh).

set -euo pipefail

SCRIPT_DIR="$(CDPATH='' cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(CDPATH='' cd -- "${SCRIPT_DIR}/.." && pwd)"

MANIFEST_PATH="${MANIFEST_PATH:-${REPO_ROOT}/installer.lock}"
OKF_REPO="${OKF_REPO:-}"
OKF_SHA="${OKF_SHA:-}"
OKF_SHA256="${OKF_SHA256:-}"
REQUIRE_PINNED="${REQUIRE_PINNED:-0}"
OUTPUT_PATH="${OUTPUT_PATH:-public/install.sh}"
GITHUB_RAW_BASE="${GITHUB_RAW_BASE:-https://raw.githubusercontent.com}"

fail() {
  echo "ERROR: $1" >&2
  exit 1
}

WORK_DIR="$(mktemp -d)"
clean_up() {
  rm -rf "${WORK_DIR}"
}
trap clean_up EXIT INT TERM

load_manifest() {
  local manifest_file="$1"
  local line key value
  local m_repo="" m_sha="" m_sha256=""

  [ -f "${manifest_file}" ] || fail "Installer manifest not found: ${manifest_file}."

  while IFS= read -r line || [ -n "${line}" ]; do
    line="${line%$'\r'}"
    case "${line}" in
      ""|\#*)
        continue
        ;;
    esac
    case "${line}" in
      *=*)
        key="${line%%=*}"
        value="${line#*=}"
        ;;
      *)
        fail "Malformed line in ${manifest_file}: '${line}'."
        ;;
    esac
    case "${key}" in
      OKF_REPO)
        m_repo="${value}"
        ;;
      OKF_SHA)
        m_sha="${value}"
        ;;
      OKF_SHA256)
        m_sha256="${value}"
        ;;
      *)
        fail "Unknown key '${key}' in ${manifest_file}."
        ;;
    esac
  done < "${manifest_file}"

  if [ -z "${OKF_REPO}" ] && [ -n "${m_repo}" ]; then
    OKF_REPO="${m_repo}"
  fi
  OKF_SHA="${m_sha}"
  OKF_SHA256="${m_sha256}"
}

validate_sha() {
  local val="$1"
  if [[ ! "${val}" =~ ^[0-9a-fA-F]{40}$ ]]; then
    fail "Invalid commit SHA '${val}': expected 40 hexadecimal characters."
  fi
}

validate_sha256() {
  local val="$1"
  if [[ ! "${val}" =~ ^[0-9a-fA-F]{64}$ ]]; then
    fail "Invalid SHA-256 digest '${val}': expected 64 hexadecimal characters."
  fi
}

verify_sha256() {
  local expected="$1"
  local target_file="$2"
  if command -v sha256sum >/dev/null 2>&1; then
    printf '%s  %s\n' "${expected}" "${target_file}" | sha256sum -c - >/dev/null
  elif command -v shasum >/dev/null 2>&1; then
    printf '%s  %s\n' "${expected}" "${target_file}" | shasum -a 256 -c - >/dev/null
  else
    fail "No SHA-256 verification tool found (sha256sum or shasum required)."
  fi
}

if [ "${REQUIRE_PINNED}" = "1" ]; then
  [ -n "${OKF_SHA}" ] || fail "OKF_SHA is required when REQUIRE_PINNED=1."
  [ -n "${OKF_SHA256}" ] || fail "OKF_SHA256 is required when REQUIRE_PINNED=1."
elif [ -n "${OKF_SHA}" ] || [ -n "${OKF_SHA256}" ]; then
  [ -n "${OKF_SHA}" ] || fail "OKF_SHA must be provided alongside OKF_SHA256."
  [ -n "${OKF_SHA256}" ] || fail "OKF_SHA256 must be provided alongside OKF_SHA."
else
  load_manifest "${MANIFEST_PATH}"
fi

OKF_REPO="${OKF_REPO:-abcubed3/okf}"

[ -n "${OKF_SHA}" ] || fail "OKF_SHA is missing from ${MANIFEST_PATH}."
[ -n "${OKF_SHA256}" ] || fail "OKF_SHA256 is missing from ${MANIFEST_PATH}."

validate_sha "${OKF_SHA}"
validate_sha256 "${OKF_SHA256}"
EXPECTED_SHA256="$(printf '%s' "${OKF_SHA256}" | tr '[:upper:]' '[:lower:]')"

RAW_URL="${GITHUB_RAW_BASE}/${OKF_REPO}/${OKF_SHA}/install.sh"
TMP_INSTALL="${WORK_DIR}/install.sh"

echo "Downloading ${RAW_URL}..."
curl -fsSL -o "${TMP_INSTALL}" "${RAW_URL}" \
  || fail "Failed to download ${RAW_URL}."

if ! verify_sha256 "${EXPECTED_SHA256}" "${TMP_INSTALL}"; then
  fail "SHA-256 mismatch for ${RAW_URL}: expected ${EXPECTED_SHA256}."
fi

echo "Verified SHA-256 (${EXPECTED_SHA256}) for ${OKF_REPO}@${OKF_SHA}."

if ! sh -n "${TMP_INSTALL}"; then
  fail "Shell syntax check (sh -n) failed for ${RAW_URL}."
fi

echo "Verified POSIX shell syntax (sh -n)."

OUTPUT_DIR="$(dirname -- "${OUTPUT_PATH}")"
mkdir -p "${OUTPUT_DIR}"
chmod 644 "${TMP_INSTALL}"
mv -f "${TMP_INSTALL}" "${OUTPUT_PATH}"

echo "Wrote verified installer to ${OUTPUT_PATH}."
