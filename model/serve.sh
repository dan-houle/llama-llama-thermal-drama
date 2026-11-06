#!/usr/bin/env bash
# Start llama-server on localhost for local coding agents.
# Usage: model/serve.sh [qwen3.6|qwen3.8|qwen3.8-flash]
#          [extra llama-server flags]
#   PORT                port to listen on (default 9931); set the gateway's
#                       UPSTREAM_PORT to match
#   CACHE_DEBUG=1       log the tokens around the point where each request
#                       stops matching its slot's cache (see model/README.md)
#   CACHE_DEBUG_TOKENS  tokens shown per side (default 40)
# See model/README.md for the one-time model downloads and verification steps.
set -euo pipefail

# The run directory's name and anything llama-server prints are in UTC,
# matching the gateway.
export TZ=UTC

model="qwen3.6"
if [[ $# -gt 0 && "$1" != -* ]]; then
  model="$1"
  shift
fi
PORT="${PORT:-9931}"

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
    # 35B MoE, ~3B active per token: fast, for iterating. KV ~20 KiB/token.
    model_args=(-hf ggml-org/Qwen3.6-35B-A3B-GGUF:Q8_0)
    ;;
  qwen3.8)
    # 27B dense: slower, stronger at agent work. KV ~64 KiB/token.
    model_args=(-hf ggml-org/Qwen3.8-27B-GGUF:Q8_0)
    ;;
  qwen3.8-flash)
    # Flash-Next, 177B MoE. KV ~24 KiB/token, plus ~6 KiB/token of keys for
    # its sparse-attention indexer. Its 28.8 GB n-gram table is read from disk
    # on demand (--lazy-mode auto does this for lookup tensors over 4 GiB), so
    # ~73 GB of the 102 GB file stays in memory.
    model_args=(-hf ggml-org/Qwen3.8-Flash-Next-GGUF:IQ4_NL)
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

  # Network: localhost only. Allow browser CORS only from localhost pages, so
  # websites you visit can't read prompts via /slots. No built-in chat UI.
  --host 127.0.0.1
  --port "$PORT"
  --cors-origins localhost
  --no-ui
  # Require the key (Authorization: Bearer or X-Api-Key) on everything but
  # /health, so web pages can't use the server.
  --api-key-file "$key_file"

  # Slots: two, so Claude Code's side requests can land in a different slot
  # from the main conversation. Non-unified KV gives each slot its own fixed
  # memory; in unified mode, idle slots get purged from GPU memory when a new
  # request starts. -c is the total, split evenly across slots: 2 x 262144
  # (the trained maximum for all three). KV for both slots: ~10 GiB for
  # qwen3.6, ~32 GiB for qwen3.8, ~15 GiB for qwen3.8-flash.
  --parallel 2
  --no-kv-unified
  --ctx-size 524288
  # Slot choice: a request goes to the slot whose cache matches the largest
  # fraction of its prompt, if that's over this threshold; otherwise to the
  # least recently used slot. Every Claude Code session starts with the same
  # ~4.7k tokens (system prompt, tools, CLAUDE.md), so at the default 0.1 a
  # long conversation still matches another session's slot and lands on it. If
  # that slot's own cache is short, the server keeps it and skips the RAM cache,
  # and the conversation is processed again in full. At 0.5 it goes to the
  # least recently used slot instead, where the RAM cache can restore it.
  --slot-prompt-similarity 0.5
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
