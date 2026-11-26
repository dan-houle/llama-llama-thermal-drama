# Llama Llama Thermal Drama 🌡️ 💻

This project is a set of tools to run an agentic coding stack fully on-device with opinionated defaults. This project was motivated by a desire to use agentic coding tools without sending proprietary or sensitive information to commercial LLM providers like OpenAI or Anthropic that utilize their customer data to train models.

Capable and dedicated people have already created the foundational building blocks for all of this, notably [llama.cpp](https://github.com/ggml-org/llama.cpp) and [Claude Code](https://github.com/anthropics/claude-code/) ([more on using it without Anthropic](#using-claude-code-without-anthropic)). This project just wires things together in a way that conforms to the project's [principles](./docs/principles.md).

The project name is a reference to Anna Dewdney's excellent Llama Llama children's book series. Head to your local bookshop and buy a copy of one of these books for a kiddo in your life. The borderline copyright-infringing "illustration" is from Gemini/Nano Banana (if you know an artist who would like to draw something for some \$\$, replacing this is on my todo list).

![Llama Llama](./images/llama-llama.png)

## Overview

The basic idea is to:

1. Run a capable open weight model using [llama.cpp](https://github.com/ggml-org/llama.cpp) configured with sane defaults for commonly available Apple Silicon hardware.
2. Run a reverse proxy in front of `llama-server` to:
   1. be the agent's only path to the model
   2. log model requests for audit and debugging, and
   3. handle transforming certain requests where agents send prompts that are incompatible with model templates.
3. Run a coding agent (using Claude Code for now) in an isolated sandbox where it can work on a specific project but not gain access to the host machine. Block all network and internet access except to the model gateway and the agent egress proxy.
4. Run an egress proxy between the coding agent and the internet to limit and log all access to the public internet to protect against prompt injection.

```mermaid
flowchart LR
    subgraph mac["Mac"]
        subgraph docker["Docker"]
            subgraph sandbox["Sandbox: no route out"]
                agent["Claude Code"]
            end
            subgraph gatewayNamespace["Shared network namespace: llama-server's port only"]
                gatewayGuard["Gateway guard"]
                gateway["Gateway"]
            end
            subgraph egressNamespace["Shared network namespace: port 443 on public addresses"]
                egressGuard["Egress guard"]
                egress["Egress proxy"]
            end
        end
        model["llama-server"]
    end
    internet["Internet"]

    agent -->|model requests, via ltd-agent-gateway| gateway
    agent -->|web requests, via ltd-agent-egress| egress
    gateway -->|via ltd-gateway-llama| model
    egress -->|via ltd-egress-internet, allowlisted hosts only| internet
```

## Repository Layout

| Directory                       | Contents                                                                                                  |
| ------------------------------- | --------------------------------------------------------------------------------------------------------- |
| [`model/`](model/README.md)     | Llama.cpp launcher described in (1) above.                                                                |
| [`gateway/`](gateway/README.md) | Reverse proxy gateway described in (2) above.                                                             |
| [`agent/`](agent/README.md)     | Coding agent described in (3) above.                                                                      |
| [`codex/`](codex/README.md)     | A Codex version of the agent described in (3) above.                                                      |
| [`egress/`](egress/README.md)   | Egress proxy described in (4) above.                                                                      |
| [`logger/`](logger/README.md)   | Shared logger used by the egress proxy and the gateway.                                                   |
| [`guard/`](guard/)              | Firewall rules for the gateway's, the egress proxy's and the Codex sandbox's ways out.                    |
| [`docs/`](docs/)                | Docs.                                                                                                     |
| `logs/`                         | `.gitignore`-d log output. These logs will contain your prompts, code, and anything else the agent reads. |

## Using Claude Code without Anthropic

Despite being maintained by Anthropic, Claude Code can be configured to point at local models and have all telemetry disabled, which is what [`agent/managed-settings.json`](agent/managed-settings.json) does. Furthermore, we don't have to trust that these configurations do what Anthropic says, because the agent has no direct route to the internet. Its only way out is the [egress proxy](egress/README.md), which allows a short list of hosts that doesn't include Anthropic's domains, and logs every request. You can confirm this with the [network checks](egress/README.md#verify).

## AI Disclaimer

Most of this project was built by Claude with human guidance and review. If you are uncomfortable using tooling built by AI coding agents, this project probably isn't for you. If you have those reservations, please do reach out if you're interested in a chat: I (Dan) share them and spend quite a bit of time grappling with this as well. That said, code committed to this project is always carefully reviewed by a human, especially in areas that impact the project's [principles](./docs/principles.md).

I (Dan) will also do my best to write docs and comments mostly by hand so you don't need to wade through slop, but that isn't true yet: most of the docs beyond this README and the [principles](./docs/principles.md) were also written by Claude. So please be patient while I get around to properly documenting things 🙏.

## Getting Started

### Requirements

- Apple Silicon Mac with about 32 GB of free memory and 21 GB of disk for the default model. Other models are described in [`model/README.md`](model/README.md).
- [Homebrew](https://brew.sh)
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) (or your preferred docker engine for mac, but be aware that only Docker Desktop has been tested).

### Setup

1. Clone this repo.

   ```sh
   git clone git@github.com:dan-houle/llama-llama-thermal-drama.git ltd
   cd ltd
   ```

2. Install the dependencies and download the default model. Model downloads are saved at `~/.cache/huggingface/hub/` by default.

   ```sh
   brew install llama.cpp jq
   llama download -hf ggml-org/Qwen3.6-35B-A3B-GGUF:Q4_K_M --no-mmproj
   ```

3. Create the API key, copy it into `gateway/.env`, which the gateway reads, and create the agent's config directory.

   ```sh
   mkdir -p ~/.config/ltd ~/.claude-sandbox
   openssl rand -hex 32 > ~/.config/ltd/llama-api-key && chmod 600 ~/.config/ltd/llama-api-key
   ```

   ```
   UPSTREAM_API_KEY=KEY_FROM_FILE
   ```

4. Copy the sample settings and sandbox rules into the agent's config directory, and the example allowlist to `egress/allowlists/allowlist.yaml`. [`agent/claude-sandbox.example/`](agent/claude-sandbox.example/README.md) describes each file. The rules tell the agent what it can reach on the network, and the allowlist is what the egress proxy lets through ([`egress/README.md`](egress/README.md), "Allowlist"), so keep the two in step.

   ```sh
   mkdir -p ~/.claude-sandbox/rules
   cp -n agent/claude-sandbox.example/settings.json ~/.claude-sandbox/
   cp agent/claude-sandbox.example/rules/sandbox.md ~/.claude-sandbox/rules/
   cp -n egress/allowlists/allowlist.example.yaml egress/allowlists/allowlist.yaml
   ```

5. In Docker Desktop, under Settings, Resources, File sharing, share: this repo, any project directories that you'd like the agent to work in, and `~/.claude-sandbox`. Docker Desktop adds `/Users` and several other directories by default, choose your own adventure but it's probably a good idea to delete the defaults and only share exactly what you need.

### Run

1. From the repo root, start the model and wait for a `listening on http://127.0.0.1:5262` log message:

   ```sh
   model/serve.sh
   ```

2. In a second terminal, also from the repo root, start the gateway and egress proxy with docker compose:

   ```sh
   docker compose up
   ```

3. In a third terminal, start the agent in a project directory. This could take a little while (under a minute) to start the first time you run it because the launcher script builds the image. Subsequent runs will use the cached build.

   ```sh
   cd <project> && <path-to-this-repo>/agent/sandbox.sh
   ```

You should see a Claude Code session open. It will ask whether you trust the directory, and may ask you to set preferences like your theme. Send a `hello` prompt or ask something simple and you should get a response. [The gateway's log](./logs/gateway/) has a summary of each request; set `GATEWAY_LOG_LEVEL=trace` in `gateway/.env` to log whole requests too.

The first response after llama-server starts will be significantly slower than subsequent prompts, because the model has to process the whole prompt, including several thousand tokens of system prompts, tool definitions, and project instructions. On the next prompt, even though the whole session is sent to `llama-server` again, it uses its prompt cache and only processes the new tokens. A new agent session benefits from this too, since it shares much of its prompt with earlier sessions. If every prompt is very slow, there could be something wrong with your cache configuration causing `llama-server` to reprocess prompts every time. See the [model README](./model/README.md) for debug steps and how to benchmark different models.

The agent can only reach the gateway and the [egress proxy](egress/README.md). With the example allowlist, the proxy allows package installs from npm and reads from public GitHub repos over HTTPS, and refuses and logs any other HTTPS request. Plain HTTP has no way out at all. When something is blocked, the agent says so on a line starting `Egress blocked:` (see the [sample rules](agent/claude-sandbox.example/README.md)).

Each directory's README covers its options, logs and checks.
