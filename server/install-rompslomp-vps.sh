#!/usr/bin/env bash
set -Eeuo pipefail

release=3d757412f09609283ab9e73bba0dbb439c45f2bb
repo=Kian1973/vakento_site
base_url="https://raw.githubusercontent.com/${repo}/${release}"
web=/var/www/vakento.nl/web
server=/var/www/vakento.nl/server
service=vakento-brein.service
runtime="rompslomp-xaf-${release:0:8}"
frontend=(werk.html js/app.js js/gate.js js/boekhouding-plus.js js/rompslomp.js)
changed=()
runtime_created=0
restart_attempted=0
backup=""

stop() {
  printf 'VAKENTO_STOP: %s\n' "$*" >&2
  exit 1
}

cleanup() {
  local status=$? target file
  trap - EXIT
  if (( status != 0 && (${#changed[@]} > 0 || runtime_created || restart_attempted) )); then
    set +e
    local rollback_ok=1
    for target in "${changed[@]}"; do
      file="${target#/var/www/vakento.nl/}"
      if [[ -e "$backup/$file" ]]; then
        cp -a -- "$backup/$file" "$target" || rollback_ok=0
      else
        mv -T -- "$target" "$backup/${file//\//_}.nieuw" || rollback_ok=0
      fi
    done
    if (( runtime_created )); then
      mv -T -- "$server/$runtime" "$backup/$runtime" || rollback_ok=0
    fi
    if (( restart_attempted )); then
      systemctl restart "$service" || rollback_ok=0
    fi
    if (( rollback_ok )); then
      printf 'VAKENTO_STOP: eerdere bestanden teruggezet. Back-up: %s\n' "$backup" >&2
    else
      printf 'VAKENTO_STOP: terugzetten vereist controle. Back-up: %s\n' "$backup" >&2
    fi
  fi
  rm -rf -- "$stage"
  exit "$status"
}

[[ $EUID -eq 0 ]] || stop "Voer dit uit op de Vakento-server in de bestaande root-SSH-sessie."
for tool in systemctl git curl node npm flock; do
  command -v "$tool" >/dev/null || stop "$tool ontbreekt."
done
[[ -d "$web/js" && -f "$server/rompslomp-import.mjs" ]] || stop "De verwachte Vakento-installatie is niet gevonden."
exec 9>/run/lock/vakento-rompslomp-deploy.lock
flock -n 9 || stop "Er loopt al een Vakento-installatie."
systemctl is-active --quiet "$service" || stop "$service draait niet."
pid=$(systemctl show "$service" -p MainPID --value)
[[ "$pid" =~ ^[1-9][0-9]*$ ]] || stop "De actieve Vakento-server kon niet worden vastgesteld."
cwd=$(readlink -f "/proc/$pid/cwd")
entry=""
while IFS= read -r -d '' argument; do
  case "$argument" in
    *.mjs|*.cjs|*.js)
      [[ "$argument" == /* ]] || argument="$cwd/$argument"
      candidate=$(readlink -f "$argument") || continue
      case "$candidate" in
        "$server"/*) [[ -f "$candidate" ]] && entry=$candidate ;;
      esac
      ;;
  esac
done < "/proc/$pid/cmdline"
[[ -n "$entry" ]] || stop "Het startbestand van $service kon niet worden vastgesteld."
grep -Eq 'import .*handleRompslompImport.*rompslomp-import\.mjs' "$entry" ||
  stop "Het actieve bestand $(basename "$entry") importeert de Rompslomp-module niet op de verwachte manier."
grep -Eq 'await[[:space:]]+handleRompslompImport\(' "$entry" ||
  stop "De actieve Vakento-server roept de Rompslomp-module niet op de verwachte manier aan."

local_curl=(curl --silent --show-error --connect-timeout 4 --max-time 12 --resolve vakento.nl:443:127.0.0.1)
health() {
  local status
  status=$("${local_curl[@]}" -o "$stage/status.json" -w '%{http_code}'     https://vakento.nl/api/import/rompslomp/status) || return 1
  [[ "$status" == 401 || "$status" == 403 ]] || return 1
  node -e 'const body = JSON.parse(require("fs").readFileSync(process.argv[1])); if (!body.error && !body.message) process.exit(1);' "$stage/status.json"
}

stage=$(mktemp -d)
trap cleanup EXIT
health || stop "De bestaande import-API geeft lokaal geen verwacht beveiligd antwoord. Er is niets gewijzigd."
mkdir -p "$stage/tree/js" "$stage/tree/backend" "$stage/runtime"
download() {
  curl --fail --silent --show-error --location --connect-timeout 8 --max-time 90 "$1" -o "$2"
}

for file in "${frontend[@]}"; do
  if [[ -f "$web/$file" ]]; then
    cp -- "$web/$file" "$stage/tree/$file"
  elif [[ "$file" == js/rompslomp.js ]]; then
    download "$base_url/$file" "$stage/tree/$file"
  else
    stop "Livebestand ontbreekt: $file."
  fi
done
cp -- "$server/rompslomp-import.mjs" "$stage/tree/backend/rompslomp-import.mjs"
sed -i "s|from \"./$runtime/xaf.mjs\"|from \"./xaf.mjs\"|" "$stage/tree/backend/rompslomp-import.mjs"
download "https://github.com/$repo/commit/$release.patch" "$stage/release.patch"
for file in "${frontend[@]}" backend/rompslomp-import.mjs; do
  if (cd "$stage/tree" && git apply --reverse --check --include="$file" "$stage/release.patch" 2>/dev/null); then
    continue
  fi
  (cd "$stage/tree" && git apply --check --include="$file" "$stage/release.patch") ||
    stop "Het livebestand $file wijkt af van de geteste versie. Er is niets gewijzigd."
  (cd "$stage/tree" && git apply --include="$file" "$stage/release.patch")
done
for file in package.json package-lock.json xaf.mjs; do
  download "$base_url/backend/$file" "$stage/runtime/$file"
done
npm --prefix "$stage/runtime" ci --omit=dev --ignore-scripts --no-audit --no-fund
module="$stage/tree/backend/rompslomp-import.mjs"
grep -q 'from "./xaf.mjs"' "$module" || stop "De koppeling naar de XAF-module ontbreekt."
sed -i "s|from \"\./xaf\.mjs\"|from \"./$runtime/xaf.mjs\"|" "$module"
ln -s "$stage/runtime" "$stage/tree/backend/$runtime"
node --input-type=module -e 'await import(process.argv[1]);' "$module"
for file in "${frontend[@]}"; do
  if [[ "$file" == *.js ]]; then
    node --input-type=module --check < "$stage/tree/$file"
  fi
done

umask 077
backup=$(mktemp -d /root/vakento-rompslomp-backup.XXXXXXXX)
for file in "${frontend[@]}"; do
  if [[ -e "$web/$file" ]]; then
    mkdir -p -- "$(dirname "$backup/web/$file")"
    cp -a -- "$web/$file" "$backup/web/$file"
  fi
done
mkdir -p "$backup/server"
cp -a -- "$server/rompslomp-import.mjs" "$backup/server/rompslomp-import.mjs"

if [[ -d "$server/$runtime" ]]; then
  cmp -s "$server/$runtime/xaf.mjs" "$stage/runtime/xaf.mjs" ||
    stop "De bestaande XAF-map bevat een andere module."
else
  chmod -R a+rX,u+w,go-w "$stage/runtime"
  chmod 755 "$stage/runtime"
  cp -a -- "$stage/runtime" "$server/$runtime"
  runtime_created=1
fi

replace_file() {
  local source=$1 target=$2 tmp
  if [[ -f "$target" ]] && cmp -s "$source" "$target"; then
    return
  fi
  tmp=$(mktemp "${target}.rompslomp.XXXXXXXX")
  if [[ -f "$target" ]]; then
    chown --reference="$target" "$tmp"
    chmod --reference="$target" "$tmp"
  else
    chown --reference="$(dirname "$target")" "$tmp"
    chmod 644 "$tmp"
  fi
  cat -- "$source" > "$tmp"
  mv -T -- "$tmp" "$target"
  changed+=("$target")
}

replace_file "$module" "$server/rompslomp-import.mjs"
restart_attempted=1
systemctl restart "$service"
healthy=0
for attempt in {1..12}; do
  if systemctl is-active --quiet "$service" && health; then
    healthy=1
    break
  fi
  sleep 1
done
(( healthy )) || stop "De bijgewerkte Vakento-service kwam niet goed op."

for file in js/rompslomp.js js/boekhouding-plus.js js/app.js js/gate.js werk.html; do
  replace_file "$stage/tree/$file" "$web/$file"
done
"${local_curl[@]}" --fail "https://vakento.nl/werk.html?release=$release" -o "$stage/live.html"
grep -Fq 'gate.js?v=rompslomp1' "$stage/live.html" || stop "Vakento serveert de verwachte Werkplaats-pagina niet."
"${local_curl[@]}" --fail "https://vakento.nl/js/app.js?v=rompslomp1" -o "$stage/live-app.js"
cmp -s "$stage/live-app.js" "$stage/tree/js/app.js" || stop "Vakento serveert de nieuwe importpagina niet."
printf 'VAKENTO_LIVE_OK\nBack-up: %s\n' "$backup"
