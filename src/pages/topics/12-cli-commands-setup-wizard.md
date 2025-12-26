---
layout: ../../layouts/DocLayout.astro
title: "CLI Commands & Setup Wizard"
description: "This page summarizes how ChunkHound’s CLI commands, setup wizard, configuration system, and MCP/agent integration fit together, including validation and test coverage."
order: 12
sourcePath: "/workspaces/deep_docs/chunkhound-55e68f4-high/chunkhound_topic_12_cli-commands-setup-wizard.md"
scope: "chunkhound"
referencesCount: 15
---

## Overview

This page summarizes how ChunkHound’s CLI commands, setup wizard, configuration system, and MCP/agent integration fit together, including validation and test coverage.

## CLI entrypoint, config, and validation

- **Entry & config hygiene** `chunkhound/api/cli/main.py` orchestrates all CLI flows: it establishes logging, resolves CLI vs. env vs. file precedence in a shared `Config`, and when validation (especially for `index`) fails it relaunches the setup wizard before emitting a hard error so users never proceed with stale embeddings [8][11].
- **Config model** `Config` merges CLI args → env vars → `.chunkhound.json` → defaults, typing `database`, `embedding`, `llm`, `mcp`, and `indexing` sections for every command and reusing `validate_for_command`, while embedding-specific metadata (API key secrets, rerankers, namespace) stems from `EmbeddingConfig`, ensuring the CLI, wizard, and MCP server all share identical provider wiring [3][11][12].
- **Validation** utilities (e.g., `validate_provider_args`) enforce provider requirements (OpenAI vs. compatible/local) so `run`, `search`, `research`, and `mcp` reject incomplete data before expensive work starts [10].

## Setup wizard & provider onboarding

- **Trigger conditions** the wizard only runs when required fields (typically embeddings) are missing; it greets the user, detects existing env-provided providers, and steps through provider selection (`VoyageAI`, `OpenAI`, `OpenAI-compatible`) via `_select_provider`, keeping onboarding interactive but non-destructive [9].
- **Provider configuration** helpers such as `_configure_provider_unified`/`_validate_provider_config` collect provider name, base URL, API key, reranker, and immediately hit the provider endpoint to confirm the model+API key pair, surfacing rich error details instead of persisting invalid data [9].
- **Persistence** `_save_configuration` summarizes provider and database choices, prompts for confirmation, writes `.chunkhound.json`, and re-instantiates `Config` so remaining CLI validation runs against the new file [9].
- **Agent setup hooks** after configuration, `_run_agent_setup` asks about Claude Code/VS Code integration, writes `mcpServers` or `servers` entries that call `chunkhound mcp`, shows instructions, and if agent tooling fails, reminds users to run `chunkhound mcp` manually—mirroring the `_show_mcp_setup_instructions` printed by the `mcp` command [2][4][9].
- **Skipping/canceling** is explicit; choosing “skip” or abort leaves the user with instructions and never auto-saves invalid data [9].

## Indexing flow (`chunkhound index`)

- **Entry responsibilities** `run_command` handles `--check-ignores`, `--simulate`, logs metadata via `RichOutputFormatter`, processes batch args, validates target path/database/provider, and instantiates `DirectoryIndexingService` with `IndexingCoordinator` plus progress callbacks before invoking `process_directory` for real indexing, ensuring discovery, progress, and stats reporting stay centralized [6].
- **Prompts & config hygiene** `_validate_run_arguments` enforces DB path/target validity and embedding credential presence, telling users to create `.chunkhound.json` or use `--no-embeddings` before heavy work begins, while the post-run prompt offers to add timed-out files to `indexing.exclude` (deduplicated, stored only on consent) without conflicting with `CHUNKHOUND_MCP_MODE/NO_PROMPTS` for automation [6].
- **Diagnostics** `_simulate_index` and `_check_ignores` reuse service layers with DuckDB fallbacks, debug Gitignore vs. ChunkHound ignore logic, and print JSON/file lists—giving users a safe “dry-run wizard” before indexing [6].

## Search & research flows

- **Search command** `chunkhound/api/cli/commands/search.py` decides between keyword and semantic strategies, requires an active `EmbeddingManager` when a semantic strategy is forced, and surfaces the same config errors the wizard prevents so CLI, wizard, and MCP behavior stay aligned [1][7].
- **Research command** ensures the database exists, registers the shared `EmbeddingManager` (same as MCP) before running the BFS-style research pipeline, so both CLI search/research and MCP rely on the same provider registry, batching, reranking, and budget management documented in the architectural guide [1][5].
- **Embedding architecture** `EmbeddingManager`/`EmbeddingProviderFactory` expose provider metadata (`name`, `model`, `dims`, batch/single inputs) across MCP, search, research, ensuring semantic requests behave uniformly regardless of entry point [1].

## MCP & agent integration

- **MCP command** flips `CHUNKHOUND_MCP_MODE`, optionally prints setup instructions for Claude/VS Code, and delegates to `chunkhound.mcp_server.stdio.main`, sharing the validated `Config`, embedding factories, and database settings with the other commands [2][4].
- **Wizard agent helpers** `_setup_claude_code`/`_setup_vscode` mimic the MCP instructions by writing configuration entries executing `chunkhound mcp` or `mcp stdio`, warning about existing setups, and printing follow-up guidance so users can immediately run the MCP server for their preferred agent [2][4][9].
- **Instruction confirmation** `_show_mcp_setup_instructions` automatically toggles `chunkhound` vs. `uv run chunkhound` based on install method, ensuring consistent `.mcp.json` or `.claude_desktop_config.json` snippets for agent clients regardless of distribution [4].

## Operational constraints & hygiene

- **Env overrides** the docs detail that `CHUNKHOUND_*` env prefixes let CI/custom scripts supply typed configs identical to interactive flows, so derived sections (`DatabaseConfig`, `EmbeddingConfig`, etc.) remain consistent, and tests reuse the same configuration helpers for reliable behavior [3][11][12].
- **Operational env guards** the CLI honors `CHUNKHOUND_MCP_MODE`/`NO_PROMPTS` so automated MCP runs stay quiet while interactive shells get prompts, `CHUNKHOUND_DATABASE__PATH` ensures per-project DuckDB targets, and `CHUNKHOUND_NO_PROMPTS` mutes interactive suggestions—allowing CLI commands to run safely from other directories while keeping config scoped [6][15].

## Tests

- `tests/provider_configs.py` shows how automated suites load `.chunkhound.json`, fall back to service probes when absent, and keep reranker-aware expectations aligned with the wizard [13].
- `tests/test_mcp_integration.py` and `tests/test_mcp_server_directory_isolation.py` instantiate `Config` with fake CLI args, register the `EmbeddingManager`, and spin up MCP sessions to assert directory isolation, embedding reuse, and directory-scoped searches—demonstrating command-level services reuse the same validation/provider wiring end-to-end [14][15].

## Responsibilities & key flows overview

- **Config & validation** enforce typed overrides via CLI/env/file, unify provider metadata, and surface errors before conducting expensive work, with all commands reusing the same helpers to preserve hygiene [3][10][11][12].
- **Setup wizard** guides onboarding, validates provider connections, persists `.chunkhound.json`, and optionally configures agents while mirroring MCP instructions so CLI, agent, and wizard experiences stay in sync [2][4][9].
- **Index** ensures targets, DBs, and embeddings are valid, walks ignores, reports diagnostics, optionally simulates, and respects automation guards; post-run prompts incorporate user consent for config changes [6].
- **Search/Research** share the same embeddings stack, validating provider readiness and reusing the registered `EmbeddingManager` for semantic queries and reranking [1][5][7].

## References

- [1] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/03-embedding-llm-managers.md` (1 chunks: L9-16)
- [2] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/07-mcp-server-cli-tooling.md` (4 chunks: L11-22, L22-23, L25-26, +1 more)
- [3] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/08-configuration-system.md` (6 chunks: L30-53, L111-116, L120-126, +3 more)
- [4] `chunkhound/chunkhound/api/cli/commands/mcp.py` (3 chunks: L56-56, L102-142, L112-167)
- [5] `chunkhound/chunkhound/api/cli/commands/research.py` (1 chunks: L28-57)
- [6] `chunkhound/chunkhound/api/cli/commands/run.py` (2 chunks: L306-334, L311-355)
- [7] `chunkhound/chunkhound/api/cli/commands/search.py` (1 chunks: L90-120)
- [8] `chunkhound/chunkhound/api/cli/main.py` (5 chunks: L82-108, L102-125, L107-135, +2 more)
- [9] `chunkhound/chunkhound/api/cli/setup_wizard.py` (31 chunks: L1-29, L681-710, L708-739, +28 more)
- [10] `chunkhound/chunkhound/api/cli/utils/validation.py` (1 chunks: L49-97)
- [11] `chunkhound/chunkhound/core/config/config.py` (8 chunks: L24-44, L45-66, L47-93, +5 more)
- [12] `chunkhound/chunkhound/core/config/embedding_config.py` (1 chunks: L71-108)
- [13] `chunkhound/tests/provider_configs.py` (1 chunks: L70-70)
- [14] `chunkhound/tests/test_mcp_integration.py` (1 chunks: L48-73)
- [15] `chunkhound/tests/test_mcp_server_directory_isolation.py` (2 chunks: L119-158, L124-152)
