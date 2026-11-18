# Principles

These are the target principles of the project. Wherever a principle is aspirational or has known gaps it will be clearly stated here and have a documented item in [GitHub issues](https://github.com/dan-houle/llama-llama-thermal-drama/issues).

## Privacy and Transparency

1. Prompts, code, project data, and model output must not leave the host machine. Tools in the project must not send them to a hosted LLM or other external service to complete work.
2. Tools in this project must not send any other data or telemetry to a third party without explicitly declaring an exception and naming the purpose in documentation.
3. The project must be able to log where each component is sending data, so users can inspect logs and understand what web traffic left the host.
4. Logs must be treated as sensitive and they must not leave the host machine. They must not contain credentials.
5. Users must be able to delete logs and / or opt out of all prompt and data logging.

## Security and Agent Isolation

1. Project tools must assume that the coding agent may be manipulated into taking malicious actions by anything it reads, including: fetched web content, files mounted from the host machine, and config files written by another agent session.
2. The project must not rely on agent configuration as a firm boundary. Settings and permission rules are a useful defense, but they only limit commands matching specific patterns, not what the command actually does, so they cannot be fully trusted.
3. The coding agent must run in an isolated sandbox with restricted permissions.
4. The agent sandbox must only have read or write access to the project directory on the host system where it was launched.
5. The agent sandbox must only have network access to the model gateway and the egress proxy.
6. (Aspirational, partially supported) Any files written to the host machine by the agent must be reviewable in a git diff.
7. (Aspirational, partially supported) The agent must not be able to write any files that alter its permissions or that the host machine may run before an engineer reviews them.
8. (Aspirational, partially supported) The agent must not be able to make any authenticated requests on behalf of the user, or have access to any credentials (i.e. GitHub, AWS, npm).
9. The agent should be able to safely run unsupervised without requiring permission prompts in the sandbox. Effort should be focused on building a firm boundary around the agent sandbox rather than requiring approval of every tool call the agent makes.
10. Project tools must not accept requests from outside the machine or from web pages.
11. This project must assume that coding agents and associated dependencies are high priority targets for malicious actors. Dependencies should be chosen thoughtfully, be kept to a minimum, be built from or verified against original source, and be locked to a known safe version where practical. New versions should be reviewed by a maintainer before being adopted, and should wait a few days after release to mitigate risk of supply chain attacks.

## Developer Experience and Workflow

1. (Aspirational, partially supported) An engineer should be able to use this set of tools to complete real work by following simple directions and should not require knowledge of running an LLM, configuring coding agents, or other concepts implemented in the repo.
2. (Aspirational) The project should provide a stock configuration that will work on a Mac with 48 GB of memory, even if this is a less capable model and slightly compromised developer experience. An engineer should be able to try out this project on a "normal" engineering laptop from the past few years so they can try out on-device agentic coding before buying an expensive computer for more capable models.
3. Coding agents must not commit changes or open PRs, and should not write PR descriptions. These are tasks for the engineer running the agent, and the moment before committing is the most natural time for them to review the work. This may be slightly controversial, since this could happen as a PR review instead, but most teams assign PRs to a coworker to review, often automatically. We should all expect our coworkers to have reviewed their own work before assigning a PR, and this is even more important when a coding agent made the changes.
