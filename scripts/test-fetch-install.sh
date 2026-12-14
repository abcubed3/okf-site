#!/bin/sh
# Offline tests for scripts/fetch-install.sh using a local curl shim.

set -eu

SCRIPT_DIR=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
REPO_ROOT=$(CDPATH='' cd -- "${SCRIPT_DIR}/.." && pwd)
FETCH_SCRIPT="${REPO_ROOT}/scripts/fetch-install.sh"

WORK_DIR=$(mktemp -d)
clean_up() {
  rm -rf "${WORK_DIR}"
}
trap clean_up EXIT INT TERM

fail() {
  echo "FAIL: $1" >&2
  exit 1
}

compute_sha256() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print tolower($1)}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{print tolower($1)}'
  elif command -v openssl >/dev/null 2>&1; then
    openssl dgst -sha256 "$1" | awk '{print tolower($NF)}'
  else
    fail "Test host has no SHA-256 tool"
  fi
}

PINNED_SHA="0123456789abcdef0123456789abcdef01234567"

create_curl_shim() {
  shim_dir="$1"
  fixtures_dir="$2"
  log_file="$3"
  mkdir -p "${shim_dir}" "${fixtures_dir}"
  cat > "${shim_dir}/curl" <<EOF
#!/bin/sh
set -eu
OUT=""
URL=""
while [ \$# -gt 0 ]; do
  case "\$1" in
    -o)
      OUT="\$2"
      shift 2
      ;;
    -H)
      shift 2
      ;;
    http://*|https://*)
      URL="\$1"
      shift
      ;;
    *)
      shift
      ;;
  esac
done
printf '%s\n' "\${URL}" >> "${log_file}"
case "\${URL}" in
  */repos/abcubed3/okf/commits/main)
    SRC="${fixtures_dir}/commit.json"
    ;;
  */repos/abcubed3/okf/contents/install.sh?ref=${PINNED_SHA})
    SRC="${fixtures_dir}/contents.json"
    ;;
  */abcubed3/okf/${PINNED_SHA}/install.sh)
    SRC="${fixtures_dir}/raw_install.sh"
    ;;
  *)
    echo "curl shim: unexpected URL \${URL}" >&2
    exit 22
    ;;
esac
if [ ! -f "\${SRC}" ]; then
  echo "curl shim: 404 Not Found for \${URL}" >&2
  exit 22
fi
cp "\${SRC}" "\${OUT}"
EOF
  chmod +x "${shim_dir}/curl"
}

VALID_SCRIPT="${WORK_DIR}/valid_install.sh"
cat > "${VALID_SCRIPT}" <<'EOF'
#!/bin/sh
set -e
echo "okf installer"
EOF
VALID_HASH=$(compute_sha256 "${VALID_SCRIPT}")

INVALID_SYNTAX_SCRIPT="${WORK_DIR}/invalid_syntax.sh"
cat > "${INVALID_SYNTAX_SCRIPT}" <<'EOF'
#!/bin/sh
if [ "unterminated" = "true"
EOF
INVALID_SYNTAX_HASH=$(compute_sha256 "${INVALID_SYNTAX_SCRIPT}")

# --- Test 1: Pinned SHA + matching SHA-256 succeeds ---
T1="${WORK_DIR}/t1"
create_curl_shim "${T1}/shim" "${T1}/fixtures" "${T1}/requests.log"
cp "${VALID_SCRIPT}" "${T1}/fixtures/raw_install.sh"

PATH="${T1}/shim:${PATH}" \
REQUIRE_PINNED=1 \
OKF_SHA="${PINNED_SHA}" \
OKF_SHA256="${VALID_HASH}" \
OUTPUT_PATH="${T1}/public/install.sh" \
  sh "${FETCH_SCRIPT}" >"${T1}/out.log" 2>&1 \
  || fail "Test 1: valid pinned fetch failed: $(cat "${T1}/out.log")"

cmp -s "${VALID_SCRIPT}" "${T1}/public/install.sh" || fail "Test 1: output content mismatch"
grep -q "https://raw.githubusercontent.com/abcubed3/okf/${PINNED_SHA}/install.sh" "${T1}/requests.log" \
  || fail "Test 1: did not fetch from immutable commit SHA URL"
echo "PASS: Test 1 (pinned SHA + matching SHA-256 succeeds)"

# --- Test 2: Mismatched SHA-256 fails closed without writing output ---
T2="${WORK_DIR}/t2"
create_curl_shim "${T2}/shim" "${T2}/fixtures" "${T2}/requests.log"
cp "${VALID_SCRIPT}" "${T2}/fixtures/raw_install.sh"

if PATH="${T2}/shim:${PATH}" \
  REQUIRE_PINNED=1 \
  OKF_SHA="${PINNED_SHA}" \
  OKF_SHA256="ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff" \
  OUTPUT_PATH="${T2}/public/install.sh" \
  sh "${FETCH_SCRIPT}" >"${T2}/out.log" 2>&1; then
  fail "Test 2: expected failure on mismatched SHA-256"
fi
grep -q "SHA-256 mismatch" "${T2}/out.log" || fail "Test 2: missing mismatch error message"
[ ! -e "${T2}/public/install.sh" ] || fail "Test 2: output file must not be written on SHA-256 mismatch"
echo "PASS: Test 2 (mismatched SHA-256 fails closed)"

# --- Test 3: Invalid shell syntax fails sh -n without writing output ---
T3="${WORK_DIR}/t3"
create_curl_shim "${T3}/shim" "${T3}/fixtures" "${T3}/requests.log"
cp "${INVALID_SYNTAX_SCRIPT}" "${T3}/fixtures/raw_install.sh"

if PATH="${T3}/shim:${PATH}" \
  REQUIRE_PINNED=1 \
  OKF_SHA="${PINNED_SHA}" \
  OKF_SHA256="${INVALID_SYNTAX_HASH}" \
  OUTPUT_PATH="${T3}/public/install.sh" \
  sh "${FETCH_SCRIPT}" >"${T3}/out.log" 2>&1; then
  fail "Test 3: expected failure on invalid shell syntax"
fi
grep -q "Shell syntax check (sh -n) failed" "${T3}/out.log" || fail "Test 3: missing sh -n failure message"
[ ! -e "${T3}/public/install.sh" ] || fail "Test 3: output file must not be written on syntax error"
echo "PASS: Test 3 (invalid shell syntax fails closed)"

# --- Test 4: REQUIRE_PINNED=1 rejects missing sha or sha256 ---
T4="${WORK_DIR}/t4"
create_curl_shim "${T4}/shim" "${T4}/fixtures" "${T4}/requests.log"
if PATH="${T4}/shim:${PATH}" \
  REQUIRE_PINNED=1 \
  OKF_SHA="" \
  OKF_SHA256="${VALID_HASH}" \
  OUTPUT_PATH="${T4}/public/install.sh" \
  sh "${FETCH_SCRIPT}" >"${T4}/out.log" 2>&1; then
  fail "Test 4a: expected failure when OKF_SHA missing with REQUIRE_PINNED=1"
fi
if PATH="${T4}/shim:${PATH}" \
  REQUIRE_PINNED=1 \
  OKF_SHA="${PINNED_SHA}" \
  OKF_SHA256="" \
  OUTPUT_PATH="${T4}/public/install.sh" \
  sh "${FETCH_SCRIPT}" >"${T4}/out.log" 2>&1; then
  fail "Test 4b: expected failure when OKF_SHA256 missing with REQUIRE_PINNED=1"
fi
if PATH="${T4}/shim:${PATH}" \
  REQUIRE_PINNED=1 \
  OKF_SHA="main" \
  OKF_SHA256="${VALID_HASH}" \
  OUTPUT_PATH="${T4}/public/install.sh" \
  sh "${FETCH_SCRIPT}" >"${T4}/out.log" 2>&1; then
  fail "Test 4c: expected failure when OKF_SHA is a branch name"
fi
echo "PASS: Test 4 (REQUIRE_PINNED validation rejects missing/unpinned inputs)"

# --- Test 5: Unpinned mode resolves commit SHA and verifies via Contents API ---
T5="${WORK_DIR}/t5"
create_curl_shim "${T5}/shim" "${T5}/fixtures" "${T5}/requests.log"
cp "${VALID_SCRIPT}" "${T5}/fixtures/raw_install.sh"
printf '{"sha":"%s"}\n' "${PINNED_SHA}" > "${T5}/fixtures/commit.json"
B64_CONTENT=$(python3 -c 'import base64,sys; print(base64.b64encode(open(sys.argv[1],"rb").read()).decode("ascii"))' "${VALID_SCRIPT}")
printf '{"content":"%s","encoding":"base64"}\n' "${B64_CONTENT}" > "${T5}/fixtures/contents.json"

PATH="${T5}/shim:${PATH}" \
OUTPUT_PATH="${T5}/public/install.sh" \
  sh "${FETCH_SCRIPT}" >"${T5}/out.log" 2>&1 \
  || fail "Test 5: auto-pinned fetch failed: $(cat "${T5}/out.log")"

cmp -s "${VALID_SCRIPT}" "${T5}/public/install.sh" || fail "Test 5: output content mismatch"
grep -q "https://raw.githubusercontent.com/abcubed3/okf/${PINNED_SHA}/install.sh" "${T5}/requests.log" \
  || fail "Test 5: did not download from resolved commit SHA URL"
echo "PASS: Test 5 (auto-pinned mode resolves SHA, verifies digest, writes output)"

# --- Test 6: Network / HTTP failure exits non-zero with clear error ---
T6="${WORK_DIR}/t6"
create_curl_shim "${T6}/shim" "${T6}/fixtures" "${T6}/requests.log"
if PATH="${T6}/shim:${PATH}" \
  OUTPUT_PATH="${T6}/public/install.sh" \
  sh "${FETCH_SCRIPT}" >"${T6}/out.log" 2>&1; then
  fail "Test 6: expected failure when GitHub API returns 404"
fi
grep -q "Failed to resolve latest commit SHA" "${T6}/out.log" || fail "Test 6: missing clear error message"
[ ! -e "${T6}/public/install.sh" ] || fail "Test 6: output file must not exist after failed fetch"
echo "PASS: Test 6 (network/HTTP failure exits non-zero cleanly)"

echo "All fetch-install.sh tests passed."
