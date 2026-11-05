# Project Principles

## Privacy and Transparency

1. Tools in this project must not send data or telemetry to any third party without explicitly naming the purpose in documentation.
1. The project must log where each component is sending data so users can inspect logs and understand what information was read and transmitted.

## Agent Isolation

1. The coding agent must run in isolated sandbox with restricted permissions and limited access to the host filesystem.
1. The agent sandbox must only have read or write access to the project directory on the host system where it was launched.
1. The agent sandbox must only have write access to files in the project directory that (a) can be audited via git and (b) cannot alter the agent's permissions.

## Security

1.

## Developer Experience

1. An engineer should be able to use this set of tools to complete real work by following simple directions and should not require knowledge of running an LLM, configuring coding agents, or other concepts implemented in the repo.
1. The project should provide a stock configuration that will work on a machine with 48 GB of VRAM, even if this is a less capable model and slightly compromised developer experience. An engineer should be able to try out this project on a "normal" engineering laptop from the past few years so they can try out on-device agentic coding before buying an expensive computer for more capable models.
