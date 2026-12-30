# Claude Code example

This folder shows how to let Claude Code read CodeFlow runs through the
read-only MCP server in this repo. It is a local example, not a published
plugin.

## What is here

- `project.mcp.json`: a project MCP config that starts
  `scripts/run_codeflow_readonly_mcp.sh` from your CodeFlow clone.
- `../mcp/readonly.mcp.json.example`: the same server as a host-level config.
- `../plugin-bundles/codeflow-coding-agent-bundle/`: a local plugin folder with
  a slash command (`commands/codeflow-proof.md`), a reviewer agent
  (`agents/codeflow-reviewer.md`), a skill
  (`skills/codeflow-adoption-router/`) and its own `.mcp.json`.

## Setup

1. Run `bash scripts/bootstrap.sh python` in your CodeFlow clone so the MCP
   server has its Python environment.
2. Copy `project.mcp.json` to your project root as `.mcp.json` and replace
   `__CODEFLOW_REPO_ROOT__` with the absolute path of your CodeFlow clone.
3. Optional: copy `commands/codeflow-proof.md` from the plugin folder into your
   project's `.claude/commands/`, and `agents/codeflow-reviewer.md` into
   `.claude/agents/`.

## Limits

- The MCP server only reads runs. It cannot start or change them.
- Nothing here is listed in a Claude Code marketplace.
