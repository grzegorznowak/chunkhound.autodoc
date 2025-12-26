---
layout: ../../layouts/DocLayout.astro
title: "MCP Server & Tool Registry"
description: "The MCP stdio entry point is the single executable that VS Code, Claude, and CLI tooling share (`chunkhound mcp stdio`), so every integration runs through one validated configur..."
order: 9
sourcePath: "/workspaces/deep_docs/chunkhound-55e68f4-high/chunkhound_topic_09_mcp-server-tool-registry.md"
scope: "chunkhound"
referencesCount: 16
---

## Overview

The MCP stdio entry point is the single executable that VS Code, Claude, and CLI tooling share (`chunkhound mcp stdio`), so every integration runs through one validated configuration, shared managers, and the same tool registry whether it’s launched from an editor or from `chunkhound api` [2][3]. Embedding and LLM provider factories are built before any services to keep budgets, batching, and heuristics consistent across all clients; this upstream sequencing is documented in the architecture notes and enforced whenever MCP, CLI research commands, or tests start [1].

## CLI & Config Handoff into MCP

- The `chunkhound api` command sets `CHUNKHOUND_MCP_MODE`, optionally prints setup instructions, preloads native-safe libraries, and immediately transfers control to `chunkhound.mcp_server.stdio.main`, so every stdio client shares the same launch path described in the CLI guide [2][3].
- `stdio.main` parses positional project paths plus shared MCP flags, builds a validated configuration with `create_validated_config`, and kills the server quietly if validation fails, ensuring downstream stdio clients never see half-configured services [6][7].
- `MCPServerBase` and `stdio.main` keep `CHUNKHOUND_MCP_MODE` enforced throughout initialization so stdout/stderr remain under control for launchers that override the `CHUNKHOUND_*` variables (project root, database path, embedding keys) instead of depending on ambient files, and logging is disabled/loguru removed to keep JSON-RPC payloads clean unless `CHUNKHOUND_DEBUG` is explicitly set [5][7].

## Stdio Lifecycle & Initialization Timing

- `StdioMCPServer` inherits from `MCPServerBase`, stores the validated config, registers tools, and exposes `call_tool` via `_initialization_complete`, so tools are only visible after services, embeddings, and the realtime indexing queue reach ready state; logging is disabled to reserve stdout for JSON-RPC frames [7].
- `server_lifespan` wraps `MCPServerBase.initialize`, marks `_initialization_complete`, yields `services`/`embedding_manager` to the MCP runtime, and cleans up on shutdown, delivering the timing contract editors need to see a full `initialize` response before background indexing runs [7].
- `run` builds the MCP `InitializationOptions`, hands the official MCP SDK’s stdio streams to the server, and, when the SDK isn’t installed, emits a minimal `initialize` response and briefly sleeps so integration tests (and non-SDK clients) still observe a sane handshake without blocking [7].
- `MCPServerBase.initialize` holds an `asyncio.Lock`, validates the database path, creates `EmbeddingManager`/`LLMManager`, wires `DatabaseServices`, resolves the CLI/config project root, and immediately kicks off `_deferred_connect_and_start` so the handshake finishes before background indexing; scan metadata is tracked in `_scan_progress` for tools like `get_stats`, so VS Code polls always reflect the current scan state [5].
- Deferred work connects to the database, spins up `RealtimeIndexingService`, and starts `_background_initial_scan` with callbacks that update `_scan_progress`, keeping initialization quick for integrations while still eventually indexing repositories the same way CLI commands do [5].

## Tool Registry, Schemas, and Execution Flow

- Tools are defined through `TOOL_REGISTRY` populated by `@register_tool`, which inspects function signatures to emit metadata (`name`, `description`, `requires_embeddings`) and generates JSON Schema for each `inputSchema`, ensuring CLI and stdio clients use identical capabilities (semantic search, regex search, deep research, etc.) [8].
- `list_tools` waits on `_initialization_complete`, filters out embedding-dependent tools when no providers are present, and returns the MCP SDK `types.Tool` entries so VS Code’s tool panel stays aligned with the CLI [7][8].
- Every tool call goes through `handle_tool_call`, which enforces existence, embedding requirements, parses arguments with `parse_mcp_arguments`, and runs `execute_tool` so errors remain structured/deterministic and any debug output follows the `debug_mode` flag [6][8].
- `execute_tool` inspects the registered implementation’s signature to inject `services`, `embedding_manager`, `llm_manager`, `scan_progress`, and `progress` (always `None` in MCP mode) before awaiting the tool; it converts `code_research` results to markdown when needed and normalizes dict-like return values so JSON-RPC responses are consistent regardless of the concrete implementation [6][8].
- Shared factories—`DatabaseServices`, `EmbeddingManager`, `LLMManager`, `RealtimeIndexingService`—are reused across CLI commands and stdio tooling to prevent divergence between `chunkhound search` and every stdio tool call [5][8].

## Lazy Imports & Integration Safety

- The module `chunkhound.mcp_server.__init__` exposes only `MCPServerBase` and `TOOL_REGISTRY` while postponing `StdioMCPServer` import via `__getattr__`, so VS Code extensions or CLI helpers that just inspect tool metadata don’t pull in heavy MCP SDK/transport dependencies until they actually start the stdio lifecycle [4].
- Because embedding and LLM managers are built ahead of services and reused across MCP, CLI, and tests, every integration observes the same provider registry, token limits, budget enforcement, and batching described in the architecture guide, keeping editor/CLI behavior in lockstep [1].
- Patching `TOOL_REGISTRY["code_research"].implementation` is the standard lever for integrations to alter synthesis behavior (e.g., steering outputs to a different LLM provider); the rest of the tool execution pipeline—including argument forwarding and response flattening—remains untouched so VS Code and CLI clients keep receiving consistent JSON-RPC results [10].

## Testing Hooks & Operational Constraints

- Tests covering directory isolation, positional path handling, and project overrides run the stdio server from different CWDs while sending real MCP requests to confirm that search hits originate from the supplied `chunkhound mcp /path`, matching how VS Code passes project roots through CLI arguments [15][16].
- All MCP tests set `CHUNKHOUND_MCP_MODE=1` plus overrides like `CHUNKHOUND_DATABASE__PATH` or `CHUNKHOUND_PROJECT_ROOT` before invoking `chunkhound mcp --stdio`, mirroring the explicit environment required by real editors or CLI scripts that must target a project without relying on implicit working directories [12][16].
- Initialization latency expectations are guarded by tests proving editors receive `initialize` responses within ~5 seconds and that `_scan_progress` surfaces through `get_stats`, verifying the deferred indexing contract works for VS Code clients [11][12].
- Integration tests exercise `execute_tool` directly, restart `RealtimeIndexingService`, and run semantic/regex searches so that stdio tool paths go through the exact backend used by CLI commands [13].
- The official MCP SDK client and manual JSON-RPC tests enumerate tools and invoke `search_regex`, confirming compatibility with both the SDK and custom runtimes [14].
- The `sitecustomize` test helper patches `CodexCLIProvider._run_exec`, overrides availability checks, and—when `CH_TEST_FORCE_SYNTHESIS=1`—provides stub synthesis behavior; these patches are gated by `CH_TEST_PATCH_CODEX=1` and optionally log to `CH_TEST_CODEX_MARK_FILE`, letting editor extensions and CLI tooling run the stdio server as a subprocess without spawning the real `codex` binary while still exercising the production code path [9].

## Responsibilities & Constraints Summary

- **CLI Layer (`chunkhound api` / `chunkhound mcp`)** – Parses args, sets `CHUNKHOUND_MCP_MODE`, preloads safe libraries, and immediately invokes the stdio server so every integration (VS Code, CLI scripts, Claude) flows through the same entry point [3].
- **Server Base (`MCPServerBase`)** – Validates config, initializes shared services/managers, tracks `_scan_progress`, starts deferred indexing, and keeps initialization within editor timeout windows while exposing `server_lifespan` for MCP runtimes [5].
- **Stdio Server (`StdioMCPServer`)** – Exchanges the MCP handshake, publishes `list_tools`, waits for initialization, routes tool calls through `call_tool`, and keeps stdout clean for JSON-RPC frames while optionally emitting fallback handshakes when the SDK is missing [7].
- **Tool Registry & Handlers** – Centralizes tool definitions, ensures schema generation, enforces embedding/LLM dependencies, injects shared services into implementations, normalizes return values, and keeps CPI-level logic identical across CLI and MCP “tools” [6][8].
- **Lazy Exports (`__init__.py`)** – Keeps MCP module lightweight for clients that only inspect registries, delaying transport imports until the stdio lifecycle runs to avoid pulling heavy dependencies into VS Code’s extension host [4].
- **Testing Hooks & Patches** – The `sitecustomize` harness ensures stubs for `CodexCLIProvider` and forced synthesis are consistently applied in subprocesses, letting integrations rely on predictable behavior during development while leaving production unchanged unless test flags are active [9].

## References

- [1] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/03-embedding-llm-managers.md` (1 chunks: L9-16)
- [2] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/07-mcp-server-cli-tooling.md` (8 chunks: L9-10, L11-22, L22-23, +5 more)
- [3] `chunkhound/chunkhound/api/cli/commands/mcp.py` (4 chunks: L56-56, L102-142, L112-167, +1 more)
- [4] `chunkhound/chunkhound/mcp_server/__init__.py` (5 chunks: L1-15, L9-20, L15-15, +2 more)
- [5] `chunkhound/chunkhound/mcp_server/base.py` (4 chunks: L22-43, L29-68, L44-87, +1 more)
- [6] `chunkhound/chunkhound/mcp_server/common.py` (7 chunks: L1-38, L9-23, L129-146, +4 more)
- [7] `chunkhound/chunkhound/mcp_server/stdio.py` (18 chunks: L45-89, L48-53, L70-98, +15 more)
- [8] `chunkhound/chunkhound/mcp_server/tools.py` (5 chunks: L1-15, L629-656, L634-667, +2 more)
- [9] `chunkhound/tests/helpers/sitecustomize.py` (2 chunks: L40-79, L50-50)
- [10] `chunkhound/tests/integration/test_mcp_code_research_codex_provider.py` (3 chunks: L53-73, L58-88, L110-146)
- [11] `chunkhound/tests/test_mcp_fix_verification.py` (1 chunks: L48-94)
- [12] `chunkhound/tests/test_mcp_initialization_timeout.py` (5 chunks: L140-195, L308-363, L327-360, +2 more)
- [13] `chunkhound/tests/test_mcp_integration.py` (1 chunks: L56-82)
- [14] `chunkhound/tests/test_mcp_official_client.py` (7 chunks: L1-33, L22-66, L67-99, +4 more)
- [15] `chunkhound/tests/test_mcp_server_directory_isolation.py` (8 chunks: L1-39, L33-69, L37-94, +5 more)
- [16] `chunkhound/tests/test_mcp_vscode_directory_argument.py` (1 chunks: L44-88)
