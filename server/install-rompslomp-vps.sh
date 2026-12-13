#!/usr/bin/env bash
set -Eeuo pipefail

release=3d757412f09609283ab9e73bba0dbb439c45f2bb
repo=Kian1973/vakento_site
base_url="https://raw.githubusercontent.com/${repo}/${release}"
web=/var/www/vakento.nl/web
server=/var/www/vakento.nl/server
service=vakento-brein.service
runtime="rompslomp-xaf-live2-${release:0:8}"
frontend=(werk.html js/app.js js/gate.js js/boekhouding-plus.js js/rompslomp.js js/contacten.js)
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
for tool in systemctl git curl node npm flock python3 runuser; do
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
local_curl=(curl --silent --show-error --connect-timeout 4 --max-time 12 --resolve vakento.nl:443:127.0.0.1)
health() {
  local status
  status=$("${local_curl[@]}" -o "$stage/status.json" -w '%{http_code}'     https://vakento.nl/api/import/rompslomp/status) || return 1
  [[ "$status" == 401 ]] || return 1
  node -e 'const body = JSON.parse(require("fs").readFileSync(process.argv[1])); if (body.error !== "Niet ingelogd.") process.exit(1);' "$stage/status.json"
}

stage=$(mktemp -d)
trap cleanup EXIT
"${local_curl[@]}" --fail https://vakento.nl/api/me -o "$stage/me.json"
node -e 'if (JSON.parse(require("fs").readFileSync(process.argv[1])).paid !== false) process.exit(1);' "$stage/me.json" ||
  stop "Het bestaande sessie-eindpunt /api/me geeft onverwachte uitvoer."
service_user=$(systemctl show "$service" -p User --value)
service_user=${service_user:-root}
service_group=$(systemctl show "$service" -p Group --value)
service_group=${service_group:-$(id -gn "$service_user")}
import_dir=/var/lib/vakento/imports
mkdir -p "$stage/tree/js" "$stage/tree/backend" "$stage/runtime"
download() {
  curl --fail --silent --show-error --location --connect-timeout 8 --max-time 90 "$1" -o "$2"
}

for file in "${frontend[@]}"; do
  if [[ -f "$web/$file" ]]; then
    cp -- "$web/$file" "$stage/tree/$file"
  elif [[ "$file" == js/rompslomp.js || "$file" == js/contacten.js ]]; then
    download "$base_url/$file" "$stage/tree/$file"
  else
    stop "Livebestand ontbreekt: $file."
  fi
done
cp -- "$server/rompslomp-import.mjs" "$stage/tree/backend/rompslomp-import.mjs"
sed -i "s|from \"./$runtime/xaf.mjs\"|from \"./xaf.mjs\"|" "$stage/tree/backend/rompslomp-import.mjs"
download "https://github.com/$repo/commit/$release.patch" "$stage/release.patch"
for file in js/boekhouding-plus.js js/rompslomp.js backend/rompslomp-import.mjs; do
  if (cd "$stage/tree" && git apply --reverse --check --include="$file" "$stage/release.patch" 2>/dev/null); then
    continue
  fi
  (cd "$stage/tree" && git apply --check --include="$file" "$stage/release.patch") ||
    stop "Het livebestand $file wijkt af van de geteste versie. Er is niets gewijzigd."
  (cd "$stage/tree" && git apply --include="$file" "$stage/release.patch")
done
cp -- "$entry" "$stage/tree/backend/entry.mjs"
python3 - "$stage/tree" "$runtime" <<'PYEDIT'
from pathlib import Path
import re
import sys

stage = Path(sys.argv[1])
runtime = sys.argv[2]

def edit(path, transform):
    f = stage / path
    old = f.read_bytes().decode("utf-8")
    new = transform(old)
    f.write_bytes(new.encode("utf-8"))

def replace(text, pattern, replacement, label):
    result, count = re.subn(pattern, replacement, text, flags=re.MULTILINE)
    if count != 1:
        raise SystemExit(f"VAKENTO_STOP: verwacht één aansluiting voor {label}, gevonden: {count}. Er is niets gewijzigd.")
    return result

def work_html(text):
    return replace(text, r'(?<=js/gate\.js\?v=)[^"]+', "rompslomp-live2", "werk.html")

def gate(text):
    return replace(text, r'(?<=\./app\.js\?v=)[^"]+', "rompslomp-live2", "gate.js")

def app(text):
    if 'from "./rompslomp.js?v=live2"' in text:
        return text
    if 'from "./rompslomp.js' in text or '"#/contacten":' in text or '"#/boekhouding-plus":' in text:
        raise SystemExit("VAKENTO_STOP: de live app bevat al een andere aansluiting voor deze routes.")
    anchor = r'^(import \{ api \} from "\./api\.js";)(\r?\n)'
    imports = [
        'import { viewRompslomp, bindRompslomp, viewAuditfiles, bindAuditfiles } from "./rompslomp.js?v=live2";',
        'import { viewContacten, bindContacten } from "./contacten.js?v=live2";',
        'import { viewBoekhoudingPlus, bindBoekhoudingPlus } from "./boekhouding-plus.js?v=live2";',
    ]
    text = replace(text, anchor, lambda m: m[0] + m[2].join(imports) + m[2], "app-imports")
    routes = ['  "#/rompslomp": viewRompslomp,', '  "#/auditfiles": viewAuditfiles,',
              '  "#/contacten": () => viewContacten(data),', '  "#/boekhouding-plus": () => viewBoekhoudingPlus(data),']
    text = replace(text, r'^const routes = \{(\r?\n)', lambda m: m[0] + m[1].join(routes) + m[1], "app-routes")
    marker = r'^([ \t]+)<a class="simple-more-link" href="#/contacten">[^\r\n]+(\r?\n)'
    link = '<a class="simple-more-link" href="#/rompslomp"><strong>Rompslomp importeren</strong><span>Contacten en auditfiles toevoegen.</span></a>'
    text = replace(text, marker, lambda m: m[0] + m[1] + link + m[2], "menu Meer")
    hooks = ['  bindRompslomp(root, { data, persist: () => save(data), toast });',
             '  bindAuditfiles(root);', '  bindContacten(root, { data, toast });',
             '  bindBoekhoudingPlus(root, { data, persist, toast });']
    return replace(text, r'^[ \t]*bindKantoor\(root, \{ data, persist, toast \}\);(\r?\n)',
                   lambda m: m[0] + m[1].join(hooks) + m[1], "app-bediening")

def server(text):
    if "routeVakentoRompslomp(req, res)" in text and f'./{runtime}/bridge.mjs' in text:
        return text
    if re.search(r'rompslomp-import\.mjs|/api/import/rompslomp|handleRompslompImport', text, flags=re.I):
        raise SystemExit("VAKENTO_STOP: de server heeft al een andere Rompslomp-koppeling.")
    pattern = r'^(const server = http\.createServer\(async \(req, res\) => \{)(\r?\n)'
    result = replace(text, pattern, lambda m: m[0] + "  if (await routeVakentoRompslomp(req, res)) return;" + m[2],
                     "Vakento-server")
    line = f'import {{ routeVakentoRompslomp }} from "./{runtime}/bridge.mjs";\n'
    if result.startswith("#!"):
        end = result.index("\n") + 1
        return result[:end] + line + result[end:]
    return line + result

edit("werk.html", work_html)
edit("js/gate.js", gate)
edit("js/app.js", app)
edit("backend/entry.mjs", server)
PYEDIT

for file in package.json package-lock.json xaf.mjs; do
  download "$base_url/backend/$file" "$stage/runtime/$file"
done
cat > "$stage/runtime/bridge.mjs" <<'BRIDGE'
import { handleRompslompImport } from "../rompslomp-import.mjs";

const origin = "https://vakento.nl";

function reply(res, status, error) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify({ error }));
  return true;
}

export async function routeVakentoRompslomp(req, res) {
  const path = req.url?.split("?")[0];
  if (!path?.startsWith("/api/import/rompslomp/")) return false;
  if (req.method !== "GET" && req.method !== "POST") return reply(res, 405, "Methode niet toegestaan.");
  if (req.headers["sec-fetch-site"] === "cross-site" || (req.method === "POST" && req.headers.origin !== origin)) {
    return reply(res, 403, "Herkomst niet toegestaan.");
  }
  if (!req.headers.cookie) return reply(res, 401, "Niet ingelogd.");
  try {
    const port = req.socket.localPort;
    const local = req.socket.localAddress;
    const address = local.includes(":") ? "[" + local + "]" : local;
    const result = await fetch(`http://${address}:${port}/api/me`, {
      headers: { cookie: req.headers.cookie, host: "vakento.nl", "x-forwarded-proto": "https" },
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    const account = result.ok ? await result.json() : null;
    if (!account?.paid || !/^[a-zA-Z0-9_-]+$/.test(String(account.id ?? ""))) {
      return reply(res, 401, "Niet ingelogd.");
    }
    return await handleRompslompImport(req, res, { user: { id: account.id } });
  } catch {
    return reply(res, 503, "De Vakento-sessie kon niet worden gecontroleerd.");
  }
}
BRIDGE
npm --prefix "$stage/runtime" ci --omit=dev --ignore-scripts --no-audit --no-fund
module="$stage/tree/backend/rompslomp-import.mjs"
grep -q 'from "./xaf.mjs"' "$module" || stop "De koppeling naar de XAF-module ontbreekt."
sed -i "s|from \"\./xaf\.mjs\"|from \"./$runtime/xaf.mjs\"|" "$module"
ln -s "$stage/runtime" "$stage/tree/backend/$runtime"
node --input-type=module -e 'await import(process.argv[1]);' "$module"
node --check "$stage/tree/backend/entry.mjs"
node --check "$stage/runtime/bridge.mjs"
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
[[ "$(dirname "$entry")" == "$server" ]] || stop "Het startbestand staat niet rechtstreeks in de servermap."
cp -a -- "$entry" "$backup/server/$(basename "$entry")"
if [[ ! -d "$import_dir" ]]; then
  install -d -m 700 -o "$service_user" -g "$service_group" "$import_dir"
fi
runuser -u "$service_user" -- test -w "$import_dir" ||
  stop "De Vakento-service kan niet in de importmap schrijven."

if [[ -d "$server/$runtime" ]]; then
  cmp -s "$server/$runtime/xaf.mjs" "$stage/runtime/xaf.mjs" &&
    cmp -s "$server/$runtime/bridge.mjs" "$stage/runtime/bridge.mjs" ||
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
replace_file "$stage/tree/backend/entry.mjs" "$entry"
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

for file in js/rompslomp.js js/contacten.js js/boekhouding-plus.js js/app.js js/gate.js werk.html; do
  replace_file "$stage/tree/$file" "$web/$file"
done
"${local_curl[@]}" --fail "https://vakento.nl/werk.html?release=$release" -o "$stage/live.html"
grep -Fq 'gate.js?v=rompslomp-live2' "$stage/live.html" || stop "Vakento serveert de verwachte Werkplaats-pagina niet."
"${local_curl[@]}" --fail "https://vakento.nl/js/app.js?v=rompslomp-live2" -o "$stage/live-app.js"
cmp -s "$stage/live-app.js" "$stage/tree/js/app.js" || stop "Vakento serveert de nieuwe importpagina niet."
printf 'VAKENTO_LIVE_OK\nBack-up: %s\n' "$backup"
contacts_status=$("${local_curl[@]}" -o /dev/null -w '%{http_code}' https://vakento.nl/api/contacts) || contacts_status=onbekend
printf 'CONTACTEN_HTTP_ZONDER_SESSIE=%s\n' "$contacts_status"
if [[ "$contacts_status" == 404 && -f "$server/contacts.mjs" ]]; then
  grep -nE '^export (async )?(function|class) [[:alnum:]_]+' "$server/contacts.mjs" |
    grep -viE 'password|secret|api[_-]?key|token' | head -15 || true
fi
