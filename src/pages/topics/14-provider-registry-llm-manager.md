---
layout: ../../layouts/DocLayout.astro
title: "Provider Registry & LLM Manager"
description: "ChunkHound centralizes LLM and embedding wiring so MCP, CLI, and tests share the same provider registries, batching heuristics, and usage-aware safeguards before services or dat..."
order: 14
sourcePath: "/workspaces/deep_docs/chunkhound-55e68f4-high/chunkhound_topic_14_provider-registry-llm-manager.md"
scope: "chunkhound"
referencesCount: 29
---

## Overview
ChunkHound centralizes LLM and embedding wiring so MCP, CLI, and tests share the same provider registries, batching heuristics, and usage-aware safeguards before services or databases spin up [1][11][12][26]. Dependency injection is expressed through `ProviderRegistry.configure`, which folds `Config` into `_setup_embedding_provider`, `_setup_database_provider`, and `_setup_language_parsers`, then hands concrete instances to `create_services` so every entry point reads from the same factory wiring [1][6][12][26].

## ProviderRegistry
### Responsibilities
- Build the embedding path: `_setup_embedding_provider` instantiates a shared `EmbeddingManager`, uses `EmbeddingProviderFactory` to build a provider from `config.embedding`, registers it (defaulting the provider for autodetectable dimensions), and re-registers it for legacy consumers via `get_provider("embedding")` [9][13][26].
- Drive persistence services: `_setup_database_provider` selects DuckDB or LanceDB per `config.database`, connects it, and registers it so `create_indexing_coordinator`, `create_search_service`, and `create_embedding_service` reuse the same `database` instance [11][12][26].
- Inject parser and embedding services: `create_indexing_coordinator`, `create_search_service`, and `create_embedding_service` pull shared database/embedding/parser instances from the registry and respect flags such as `embeddings_disabled` or per-service batch overrides [1][9][20][26].
- Offer a global API: `get_registry().get_provider` plus helpers (`create_indexing_coordinator`, `create_search_service`, `create_embedding_service`) let MCP/tooling/tests reuse registry-backed wiring without duplicating creation logic, preserving budget and provider selection across contexts [12][17][26].

## LLMManager
### Responsibilities
- Enforce the dual-provider model: the constructor receives role-specific config dicts (utility for fast follow-ups, synthesis for final analyses), builds each provider via `_create_provider`, and exposes safe accessors plus `is_configured` so callers know when both roles are ready [1][14].
- Select concrete providers: `_create_provider` defaults to `"openai"` unless overridden, looks up the provider class in `_providers` (Anthropic, OpenAI, Codex CLI, etc.), and constructs it with shared params (`api_key`, `model`, `timeout`, `max_retries`) plus provider-specific knobs (reasoning effort for OpenAI/Codex; Anthropic thinking/effort/context-management flags) [10][14][23][24][25].
- Aggregate observability: `health_check` and `get_usage_stats` delegate to each provider so monitoring surfaces per-role availability, token counts, and request rates [14][17][23][24][25].
- Surface extensibility: `register_provider` lets tests or feature work register a new provider class under a name discoverable via the factory map, aligning with inheriting batching/usage contracts when hooking new backends [1][4][14].

## Key Types
| Type | Responsibility | Location | Notes |
| --- | --- | --- | --- |
| `ProviderRegistry` | Dependency injection container for embedding, database, parser, and service wiring. | `chunkhound/registry/__init__.py` [26] | Holds config, lazily builds embedding/database providers, exposes `create_*` helpers. |
| `LLMConfig` | Typed configuration that resolves CLI/env/file overrides, per-role provider/model overrides, and reasoning budgets. | `chunkhound/core/config/llm_config.py` [10] | Produces `utility_config`/`synthesis_config` dictionaries consumed by `LLMManager`. |
| `EmbeddingManager` | Tracks registered embedding providers, default selection, and shared metadata like dims or reranking readiness. | `chunkhound/embeddings.py` [13] | Used by registry, CLI, MCP, and services to share heuristics and usage counters. |
| `LLMManager` | Factory for dual LLM providers, usage snapshots, health checks, and provider registry. | `chunkhound/llm_manager.py` [14] | Central orchestrator for research and synthesis stages. |
| `LLMProvider` implementations | Concrete clients (OpenAI, Anthropic, Codex CLI, etc.) that supply completions, health, usage, and budget wiring. | `chunkhound/providers/llm/…` [22][23][24][25] | Each provider must return usage stats, support `complete`/`complete_batch`, and honor manager-isolated configs. |

## Data & Control Flow
1. CLI/MCP parse arguments and environment to build a `Config` (CLI > config file > env > defaults) so `LLMConfig` and `EmbeddingConfig` have deterministic precedence and validation before services start [3][10].
2. `configure_registry(config)` runs once per process, calling `_setup_embedding_provider` (via `EmbeddingProviderFactory`), `_setup_database_provider`, and parser registration so embedding and database providers become sharable singletons [9][11][13][26].
3. `create_services(..., embedding_manager)` registers the embedding provider instance in the registry, then returns the unified `DatabaseServices` bundle so MCP, CLI, and tests reference the same services [11][12][26].
4. Entry points requiring deep research (research CLI or `MCPServerBase`) ensure the embedding registry (for reranking) and an `LLMManager` (for dual models) exist before invoking tool logic such as `deep_research_impl`, which enforces reranker and LLM availability [1][6][16][17].
5. `LLMConfig.get_provider_configs` builds per-role dicts with provider, model, reasoning effort (Codex/OpenAI only), and Anthropic thinking/effort/context-management flags, then passes them to `LLMManager` so each provider instance honors role-specific budgets and heuristics [10][23][24][29].
6. During research operations, services query `llm_manager.get_usage_stats()` and `health_check()` (per role) while `deep_research_impl` pulls the utility provider for follow-ups and the synthesis provider for final write-ups, aligning monitoring with per-provider metrics [1][14][17].

## Usage Tracking & Monitoring
- Each provider implementation exposes `get_usage_stats`; the Codex CLI provider reports request counts and token estimates, Anthropic records model/effort usage, and OpenAI surfaces retry-friendly stats so higher layers can track budgets [23][24][25].
- `LLMManager.get_usage_stats` merges per-role snapshots under `utility` and `synthesis`, making `MCPServerBase` tools and health `/debug` endpoints show aggregated usage for both stages [14][16][17].
- `health_check` runs each provider’s async probe and returns `not_configured` for missing roles so tooling can gate execution until both roles are healthy or explicitly skipped [1][14][17].

## Operational Constraints
- Research operations stop if reranking or LLM providers are unavailable; `deep_research_impl` raises errors pointing to `.chunkhound.json` or `CHUNKHOUND_LLM_*` variables and `LLMManager.is_configured()` returns `False` until both roles initialize [1][6][14][17].
- Provider selection is restricted to the literal list (`openai`, `ollama`, `claude-code-cli`, `codex-cli`, `gemini`, `anthropic`) so mis-typed names or missing implementations fail fast with avalaible-provider hints [10][14].
- Anthropic-specific features (thinking, interleaving, context management, effort) are only added when the provider equals `"anthropic"`, and extra keys such as `clear_tool_uses_trigger_tokens` are only set when the provider signals support [10][14][23][28].
- Embedding-dependent services honor `config.embeddings_disabled`, default batch sizes (1000 for embeddings, 5000 for DB with overrides), and provider token heuristics (e.g., 20 % buffer on concurrency) so search cycles stay within provider limits [1][21][26].

## Testing, Extensions, and Observability Hooks
- Tests monkeypatch `LLMManager._create_provider` to inject fake providers that track prompt patterns, tokens, and deterministic outputs without hitting real APIs [4][27][28].
- `test_llm_config_per_role_provider_overrides` and `test_llm_config_codex_reasoning_effort_per_role` ensure CLI/environment overrides flow into `LLMManager`, keeping role-specific budgets isolated [29].
- `LLMManager.register_provider` keeps `_providers` up to date so new LLMs get usage tracking, reasoning-effort wiring, and monitoring hooks [1][14].
- The setup wizard collects provider/model/api-key data, validates it through `_validate_provider_config`, and writes back to config so CLI users don’t misconfigure roles before `LLMManager` loads them [7][10].

## References

- [1] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/03-embedding-llm-managers.md` (5 chunks: L9-16, L18-22, L35-39, +2 more)
- [2] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/07-mcp-server-cli-tooling.md` (1 chunks: L31-32)
- [3] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/08-configuration-system.md` (4 chunks: L120-126, L128-133, L136-143, +1 more)
- [4] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/09-testing-strategy-fixtures.md` (4 chunks: L26-31, L27-31, L32-36, +1 more)
- [5] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/10-real-time-indexing-watchdog-integration.md` (4 chunks: L176-181, L211-218, L213-217, +1 more)
- [6] `chunkhound/chunkhound/api/cli/commands/research.py` (5 chunks: L1-28, L3-18, L44-67, +2 more)
- [7] `chunkhound/chunkhound/api/cli/setup_wizard.py` (2 chunks: L1778-1813, L1806-1835)
- [8] `chunkhound/chunkhound/core/config/embedding_config.py` (1 chunks: L237-284)
- [9] `chunkhound/chunkhound/core/config/embedding_factory.py` (1 chunks: L65-106)
- [10] `chunkhound/chunkhound/core/config/llm_config.py` (15 chunks: L1-33, L17-48, L34-66, +12 more)
- [11] `chunkhound/chunkhound/database.py` (5 chunks: L85-108, L89-118, L119-147, +2 more)
- [12] `chunkhound/chunkhound/database_factory.py` (4 chunks: L62-98, L78-108, L89-93, +1 more)
- [13] `chunkhound/chunkhound/embeddings.py` (2 chunks: L48-95, L73-113)
- [14] `chunkhound/chunkhound/llm_manager.py` (21 chunks: L1-29, L3-12, L15-41, +18 more)
- [15] `chunkhound/chunkhound/mcp_server/__init__.py` (3 chunks: L1-15, L9-20, L25-38)
- [16] `chunkhound/chunkhound/mcp_server/base.py` (4 chunks: L129-148, L132-153, L134-156, +1 more)
- [17] `chunkhound/chunkhound/mcp_server/tools.py` (1 chunks: L573-595)
- [18] `chunkhound/chunkhound/parsers/mappings/c.py` (3 chunks: L419-456, L420-447, L426-462)
- [19] `chunkhound/chunkhound/parsers/mappings/cpp.py` (3 chunks: L637-674, L649-677, L672-698)
- [20] `chunkhound/chunkhound/parsers/mappings/go.py` (3 chunks: L191-242, L196-230, L203-248)
- [21] `chunkhound/chunkhound/parsers/mappings/python.py` (1 chunks: L605-651)
- [22] `chunkhound/chunkhound/providers/llm/__init__.py` (3 chunks: L1-15, L3-7, L9-15)
- [23] `chunkhound/chunkhound/providers/llm/anthropic_llm_provider.py` (2 chunks: L22-58, L90-109)
- [24] `chunkhound/chunkhound/providers/llm/codex_cli_provider.py` (2 chunks: L505-538, L506-538)
- [25] `chunkhound/chunkhound/providers/llm/openai_llm_provider.py` (3 chunks: L1-39, L21-58, L59-96)
- [26] `chunkhound/chunkhound/registry/__init__.py` (19 chunks: L1-29, L90-119, L104-142, +16 more)
- [27] `chunkhound/tests/provider_configs.py` (2 chunks: L85-109, L102-126)
- [28] `chunkhound/tests/test_anthropic_provider.py` (1 chunks: L313-351)
- [29] `chunkhound/tests/unit/test_llm_config_per_role.py` (3 chunks: L1-33, L30-55, L34-72)
