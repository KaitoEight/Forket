#!/usr/bin/env bash
# Chạy toàn bộ migration + test SQL trên một Postgres tạm. KHÔNG BAO GIỜ chạy vào Supabase thật.
#
#   bash supabase/tests/run.sh
#
# - Máy cá nhân: tự dựng một cụm Postgres riêng (cổng 55432, dữ liệu trong thư mục tạm), không đụng Postgres đang có.
#   Cần cài PostgreSQL 15 trở lên. Đổi nơi để dữ liệu: FORKET_PG_DIR=/đường/dẫn
# - CI: đặt PGHOST, PGPORT, PGUSER, PGPASSWORD để dùng Postgres có sẵn (chỉ nhận localhost).
#
# Các nhánh kiểm tra chạy song song, mỗi nhánh một database nhân bản từ database mẫu.
set -uo pipefail

TESTS="$(cd "$(dirname "$0")" && pwd)"
MIGRATIONS="$(cd "$TESTS/../migrations" && pwd)"
export PGCLIENTENCODING=UTF8
export PGCONNECT_TIMEOUT=10

# ---------- Tìm Postgres ----------
if ! command -v psql >/dev/null 2>&1 || { [ -z "${PGHOST:-}" ] && ! command -v initdb >/dev/null 2>&1; }; then
  for d in /c/Program\ Files/PostgreSQL/*/bin /usr/lib/postgresql/*/bin /opt/homebrew/opt/postgresql*/bin; do
    [ -d "$d" ] && PATH="$d:$PATH"
  done
fi
command -v psql >/dev/null 2>&1 || { echo "Không thấy psql. Hãy cài PostgreSQL 15 trở lên."; exit 2; }

if [ -n "${PGHOST:-}" ]; then
  case "$PGHOST" in
    localhost|127.0.0.1|::1) ;;
    *) echo "Từ chối chạy: PGHOST=$PGHOST không phải máy này."; exit 2 ;;
  esac
else
  BASE="${FORKET_PG_DIR:-${TMPDIR:-/tmp}/forket-pgtest}"
  mkdir -p "$BASE"
  export PGHOST=localhost PGPORT=55432 PGUSER=postgres
  if [ ! -f "$BASE/data/PG_VERSION" ]; then
    initdb -D "$BASE/data" -U postgres -A trust -E UTF8 --locale=C >/dev/null || { echo "initdb lỗi"; exit 2; }
  fi
  if ! pg_ctl -D "$BASE/data" status >/dev/null 2>&1; then
    # Tách hẳn stdin/stdout để server không giữ pipe của lệnh gọi
    pg_ctl -D "$BASE/data" -l "$BASE/server.log" -o "-p $PGPORT" -w start </dev/null >/dev/null 2>&1 \
      || { echo "Không bật được Postgres, xem $BASE/server.log"; exit 2; }
    trap 'pg_ctl -D "$BASE/data" -m fast stop >/dev/null 2>&1' EXIT
  fi
fi

OUT="$(mktemp -d)"

# ---------- Hàm dùng chung ----------
sql() { psql -X -q -v ON_ERROR_STOP=1 "$@" </dev/null; }

# apply <db> <file...>: mỗi file một transaction, dừng ở lỗi đầu tiên
apply() {
  local db="$1" f out; shift
  for f in "$@"; do
    # pg_net không có ngoài Supabase; stubs.sql thay bằng schema net giả
    if ! out=$(sed -E 's/^[[:space:]]*create extension if not exists pg_net[^;]*;/-- pg_net: stubs.sql/I' "$f" \
        | psql -X -q -v ON_ERROR_STOP=1 -1 -d "$db" -f - 2>&1); then
      echo "  LỖI khi chạy $(basename "$f") trên $db"
      echo "$out" | grep -v NOTICE | head -20
      return 1
    fi
  done
}

create_db() { # <db> [mẫu]
  sql -d postgres -c "set client_min_messages = error" -c "drop database if exists $1 with (force)" \
    -c "create database $1 ${2:+template $2}" >/dev/null
}

# check <db> <test.sql> [tham số psql]: đạt khi psql thoát 0 và có ít nhất một dòng "ok"
check() {
  local db="$1" name="$2"; shift 2
  local log="$OUT/$db-$name.log" n
  if ! sql -d "$db" "$@" -f "$TESTS/sql/$name.sql" >"$log" 2>&1; then
    echo "  HỎNG  $db / $name"
    grep -E 'ERROR|FAIL' "$log" | head -5
    return 1
  fi
  n=$(grep -c 'NOTICE:  ok' "$log")
  if [ "$n" -eq 0 ]; then echo "  HỎNG  $db / $name: không có kiểm tra nào chạy"; return 1; fi
  echo "  đạt   $db / $name ($n)"
}

# rls_checks.sql luôn kết thúc bằng một lỗi có chủ đích để hoàn tác dữ liệu giả
rls() {
  psql -X -q -d "$1" -f "$TESTS/rls_checks.sql" >"$OUT/$1-rls.log" 2>&1 </dev/null
  if grep -q 'ALL RLS CHECKS PASSED' "$OUT/$1-rls.log"; then echo "  đạt   $1 / rls_checks"; return 0; fi
  echo "  HỎNG  $1 / rls_checks"; grep ERROR "$OUT/$1-rls.log" | head -3; return 1
}

# ---------- Database mẫu ----------
before=(); after=()
for f in "$MIGRATIONS"/*.sql; do
  v="$(basename "$f")"; v="${v%%_*}"
  if [ "$v" -lt 20261218000000 ]; then before+=("$f"); elif [ "$v" -gt 20261218000200 ]; then after+=("$f"); fi
done
F0=("$MIGRATIONS"/20261218000000_*.sql)
F1=("$MIGRATIONS"/20261218000100_*.sql)
F2=("$MIGRATIONS"/20261218000200_*.sql)

echo "== migration"
{
  create_db tpl_file0 && sql -d tpl_file0 -f "$TESTS/stubs.sql" >/dev/null 2>&1 && apply tpl_file0 "${before[@]}" "${F0[@]}" \
    && create_db tpl_phase1 tpl_file0 && apply tpl_phase1 "${F1[@]}" "${F2[@]}" \
    && create_db tpl_full tpl_phase1 && apply tpl_full "${after[@]}"
} || { echo "KHÔNG ĐẠT: migration lỗi"; exit 1; }
echo "  đạt   $((${#before[@]} + 3 + ${#after[@]})) file"

# ---------- Các nhánh kiểm tra ----------
phase1_tests() { # sau bước 1: app cũ vẫn chạy, quyền mới đã đúng
  local rc=0
  check "$1" old_client || rc=1
  check "$1" security -v p2=0 || rc=1
  check "$1" social_features || rc=1
  check "$1" place_visibility || rc=1
  return $rc
}
full_tests() { # đủ mọi migration
  local rc=0
  check "$1" security -v p2=1 || rc=1
  check "$1" security_full_chain || rc=1
  check "$1" social_features || rc=1
  check "$1" place_visibility || rc=1
  rls "$1" || rc=1
  return $rc
}

lane_file0() { check t_file0 security_file_alone; }
lane_phase1() { local rc=0; phase1_tests t_phase1 || rc=1; rls t_phase1 || rc=1; return $rc; }
lane_phase1_again() { apply t_phase1_again "${F0[@]}" "${F1[@]}" "${F2[@]}" && phase1_tests t_phase1_again; }
lane_full() { full_tests t_full; }
lane_full_again() { # chạy lại các file trên database đã đủ, có dữ liệu cũ còn toạ độ
  local rc=0
  sql -d t_full_again -f "$TESTS/sql/legacy_coords_prep.sql" >/dev/null || return 1
  apply t_full_again "${F0[@]}" "${F1[@]}" "${F2[@]}" "${after[@]}" || return 1
  check t_full_again legacy_coords_check || rc=1
  full_tests t_full_again || rc=1
  return $rc
}
lane_data() { check t_data data_fixes; }
lane_groups() {
  check t_groups data_groups || return 1
  apply t_groups "${F1[@]}" || return 1
  check t_groups data_groups_backfill
}

echo "== kiểm tra"
create_db t_file0 tpl_file0 && create_db t_phase1 tpl_phase1 && create_db t_phase1_again tpl_phase1 \
  && create_db t_full tpl_full && create_db t_full_again tpl_full && create_db t_data tpl_full && create_db t_groups tpl_full \
  || { echo "KHÔNG ĐẠT: không tạo được database"; exit 1; }

lanes=(file0 phase1 phase1_again full full_again data groups)
pids=()
for l in "${lanes[@]}"; do "lane_$l" >"$OUT/lane-$l.txt" 2>&1 & pids+=($!); done
fails=0
for i in "${!lanes[@]}"; do
  wait "${pids[$i]}" || fails=$((fails + 1))
  cat "$OUT/lane-${lanes[$i]}.txt"
done

if [ "$fails" -gt 0 ]; then echo "KHÔNG ĐẠT: $fails nhánh hỏng (log: $OUT)"; exit 1; fi
echo "TẤT CẢ ĐẠT: $(cat "$OUT"/*.log | grep -c 'NOTICE:  ok') kiểm tra"
rm -rf "$OUT"
