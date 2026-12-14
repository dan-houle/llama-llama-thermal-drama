#!/usr/bin/env bash
# The ltd-codex-openai image's entrypoint: checks the sandbox, sets up this
# session's config folder, then starts Codex. Arguments go on to codex.
#   CODEX_HOME  the session's config folder, scratch space that
#               compose.openai.yaml clears at exit. sandbox.sh mounts the
#               ChatGPT login's folder, auth/, inside it.
set -euo pipefail

: "${CODEX_HOME:?not set; start the container with sandbox.sh}"

# Refuse to start without the guard's rules, which refuse every private
# address with "No route to host". The default route's gateway is a private
# address that answers or drops when nothing refuses it.
gateway_hex=$(awk '$2 == "00000000" { print $3; exit }' /proc/net/route)
if [[ -z "$gateway_hex" ]]; then
  echo "codex-openai: this container has no route out; start it with sandbox.sh" >&2
  exit 1
fi
gateway_ip=$(printf '%d.%d.%d.%d' "0x${gateway_hex:6:2}" "0x${gateway_hex:4:2}" \
  "0x${gateway_hex:2:2}" "0x${gateway_hex:0:2}")
probe=$(timeout 3 bash -c "< /dev/tcp/$gateway_ip/9" 2>&1 || true)
if [[ "$probe" != *"No route to host"* ]]; then
  echo "codex-openai: $gateway_ip isn't refused, so the guard's rules aren't in place; not starting" >&2
  exit 1
fi

# The ChatGPT login lives in the mounted auth folder, so it lasts across
# sessions while the rest of CODEX_HOME doesn't. Codex follows the link, and
# writes its replacements and its lock file beside the target.
auth_dir="$CODEX_HOME/auth"
if [[ ! -d "$auth_dir" || ! -w "$auth_dir" ]]; then
  echo "codex-openai: no writable $auth_dir for the ChatGPT login; start the container with sandbox.sh" >&2
  exit 1
fi
ln -s auth/auth.json "$CODEX_HOME/auth.json"

# The files from the Mac, read-only. sandbox.sh creates them if missing.
user_config=/etc/ltd-codex/config.toml
user_instructions=/etc/ltd-codex/AGENTS.md

# Copies, so changes made in the TUI last only for this session.
cp "$user_config" "$CODEX_HOME/config.toml"
cp "$user_instructions" "$CODEX_HOME/AGENTS.md"

# Trusted, so Codex loads the project's AGENTS.md files without asking. That
# loads its .codex config and exec policies too, within requirements.toml; the
# agent can't change them, since sandbox.sh mounts .codex read-only. A literal
# TOML string can't hold a single quote.
workdir=$(pwd -P)
if [[ "$workdir" == *"'"* ]]; then
  echo "codex-openai: can't mark $workdir trusted, since its path has a single quote; not starting" >&2
  exit 1
fi
printf "\n[projects.'%s']\ntrust_level = \"trusted\"\n" "$workdir" >> "$CODEX_HOME/config.toml"

echo "codex-openai: starting in $workdir" >&2
# codex login signs out first, which deletes the link to the saved login, so
# its login would be saved in scratch space. Only login status runs, without
# --strict-config, which codex login refuses; sign in from the TUI.
if [[ "${1:-}" == login ]]; then
  if [[ "${2:-}" != status ]]; then
    echo "codex-openai: sign in from Codex's sign-in screen instead (codex/README.md, Setup)" >&2
    exit 1
  fi
  exec codex login status
fi
# --strict-config refuses a key Codex doesn't know in any config file.
exec codex --strict-config "$@"
