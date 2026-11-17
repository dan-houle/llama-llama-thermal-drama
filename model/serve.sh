#!/usr/bin/env bash
# Start llama-server on localhost for local coding agents.
# Usage: model/serve.sh [qwen3.6|qwen3.8|qwen3.8-flash]
#          [extra llama-server flags]
#   PORT                port to listen on (default 5262); set the gateway's
#                       UPSTREAM_PORT and its guard's LLAMA_SERVER_PORT in
#                       compose.yaml to match
#   CACHE_DEBUG=1       log the tokens around the point where each request
#                       stops matching its slot's cache (see model/README.md)
#   CACHE_DEBUG_TOKENS  tokens shown per side (default 40)
# See model/README.md.
set -euo pipefail

# The run directory's name and anything llama-server prints are in UTC,
# matching the gateway.
export TZ=UTC

model="qwen3.6"
if [[ $# -gt 0 && "$1" != -* ]]; then
  model="$1"
  shift
fi
PORT="${PORT:-5262}"

# llama-server's own prompt-cache debugging (see the header). It writes
# snippets of conversation text to server.log.
if [[ "${CACHE_DEBUG:-0}" == "1" ]]; then
  export LLAMA_SERVER_SLOTS_DEBUG=1
  export LLAMA_SERVER_SLOTS_N_DIFF="${CACHE_DEBUG_TOKENS:-40}"
fi

# Per-model settings. All are hybrid models: three linear-attention layers per
# full-attention layer, and only the full-attention layers keep a KV cache.
case "$model" in
  qwen3.6)
    # 35B MoE, ~3B active per token: fast, the default. KV ~20 KiB/token.
    model_args=(-hf ggml-org/Qwen3.6-35B-A3B-GGUF:Q4_K_M)
    ;;
  qwen3.8)
    # 27B dense: slower, stronger at agent work. KV ~64 KiB/token.
    model_args=(-hf ggml-org/Qwen3.8-27B-GGUF:Q4_K_M)
    ;;
  qwen3.8-flash)
    # Flash-Next, 177B MoE. KV ~24 KiB/token, plus ~6 KiB/token of keys for
    # its sparse-attention indexer. --lazy-mode on reads its 28.8 GB n-gram
    # table from disk on demand, so ~72 GB of the 102 GB file loads at startup.
    # That's also the default for tensors over 4 GiB; stated because we count
    # on it. Keeping the table resident costs ~21 GB and adds no speed (see
    # model/README.md).
    model_args=(-hf ggml-org/Qwen3.8-Flash-Next-GGUF:IQ4_NL --lazy-mode on)
    ;;
  *)
    echo "unknown model '$model' (expected qwen3.6, qwen3.8 or" \
      "qwen3.8-flash)" >&2
    exit 1
    ;;
esac

key_file="$HOME/.config/ltd/llama-api-key"
if [[ ! -f "$key_file" ]]; then
  echo "missing API key file $key_file (see model/README.md)" >&2
  exit 1
fi

repo_root="$(cd "$(dirname "$0")/.." && pwd)"
log_dir="$repo_root/logs/llama-server/$(date +%Y%m%d-%H%M%S)-$model"
mkdir -p "$log_dir"
llama-server --version > "$log_dir/version.txt" 2>&1

# Defaults we rely on but don't set: --jinja (chat templates, needed for tool
# calls), -ngl auto (as many layers on the GPU as fit, normally all), -fa auto
# (flash attention), --cache-prompt (reuse the KV cache across requests).
args=(
  # Model (from the case above): read only from the local Hugging Face cache,
  # so startup never touches the network or picks up a changed file. Text
  # only: skip the vision projector.
  "${model_args[@]}"
  --offline
  --no-mmproj
  --alias "$model"

  # Network: localhost only. Same-origin requests only, so no web page can read
  # prompts via /slots, and a request must name localhost or a loopback address
  # as its Host, which stops DNS rebinding. No built-in chat UI.
  --host 127.0.0.1
  --port "$PORT"
  --cors-origins localhost
  --no-ui
  # Require the key (Authorization: Bearer or X-Api-Key) on everything but
  # /health, so web pages can't use the server.
  --api-key-file "$key_file"

  # Slots: one of 131072 tokens, half the trained maximum of all three, which
  # keeps qwen3.8 within a 48 GB Mac. It assumes one session at a time: a
  # second session takes over the slot, and the first then relies on the RAM
  # cache to come back. KV: ~2.6 GiB for qwen3.6, ~8 GiB for qwen3.8, ~3.9 GiB
  # for qwen3.8-flash. Claude Code has to agree:
  # CLAUDE_CODE_MAX_CONTEXT_TOKENS in the agent's managed settings is this
  # slot size. Non-unified KV only matters with more slots:
  # each gets its own fixed memory, where unified mode purges idle slots from
  # GPU memory when a new request starts.
  --parallel 1
  --no-kv-unified
  --ctx-size 131072
  # Slot choice: a request whose prompt matches the slot's cache by more than
  # this fraction reuses that cache as it stands; otherwise the server first
  # saves the slot to the RAM cache and restores the best match from it. Every
  # Claude Code session starts with the same ~4.7k tokens (system prompt,
  # tools, CLAUDE.md), so at the default 0.1 a long conversation coming back
  # after another session's short request still matches, skips the RAM cache
  # and is processed again. At 0.5 the RAM cache can restore it (see
  # model/README.md).
  --slot-prompt-similarity 0.5
  # Idle slots: by default, each request first copies every other idle slot
  # that changed since its last copy into the RAM cache. That's for unified
  # KV, which then clears the idle slots. Here slots keep their cache, and a
  # slot is still saved when another conversation takes it, so the copy only
  # delays the request (see model/README.md).
  --no-cache-idle-slots
  # Already the default, stated so it stays that way: a request over the
  # slot size fails with an error rather than silently losing the start of
  # the conversation.
  --no-context-shift

  # Prompt cache, all at defaults; written out because we'll tune them while
  # debugging eviction. --reasoning-preserve keeps earlier turns' reasoning in
  # the history; templates that drop it (qwen3.6's does) rewrite history
  # mid-prompt. llama.cpp maps it onto each template's own switch.
  # --cache-ram: RAM copy of slot caches (MiB), restored if a slot gets
  # overwritten. Checkpoints: linear-attention layers can't rewind to an
  # arbitrary token, so a change mid-prompt rolls back to the nearest
  # checkpoint, or to the start if there is none.
  --reasoning-preserve
  --cache-ram 8192
  --ctx-checkpoints 32
  --checkpoint-min-step 8192

  # Logs: the server log, plus each fully rendered prompt (the exact text the
  # KV cache is matched against) as one file per request.
  --log-file "$log_dir/server.log"
  --log-prompts-dir "$log_dir/prompts"
)

echo "Serving $model, logging to $log_dir" \
  "${LLAMA_SERVER_SLOTS_DEBUG:+(cache debug on)}"
exec llama-server "${args[@]}" "$@"
