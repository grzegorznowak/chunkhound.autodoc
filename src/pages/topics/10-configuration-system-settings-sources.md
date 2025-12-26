---
layout: ../../layouts/DocLayout.astro
title: "Configuration System & Settings Sources"
description: "`chunkhound` configuration flows from CLI flags, explicit files, and `CHUNKHOUND_*` environment variables into typed Pydantic models before services like embedding managers or `..."
order: 10
sourcePath: "/workspaces/deep_docs/chunkhound-55e68f4-high/chunkhound_topic_10_configuration-system-settings-sources.md"
scope: "chunkhound"
referencesCount: 16
---

## Overview
`chunkhound` configuration flows from CLI flags, explicit files, and `CHUNKHOUND_*` environment variables into typed Pydantic models before services like embedding managers or `LLMManager` start. This page documents responsibilities, precedence, validation, and settings sources so agents can reproduce merge logic and reason about divergences from “auto-loading” expectations (CLI ≫ file ≫ env ≫ defaults, with no hidden discovery) [3], [9].

## System Architecture
**Style**: Layered control-plane with deterministic overrides anchored around explicit configuration entry points.

**Layers**:
```
┌──────────────────────────────┐
│ CLI/Env Input Layer (args,   │
│ CHUNKHOUND_ env vars, files) │
├──────────────────────────────┤
│ Config Resolution Layer      │
│ (Config, _deep_merge, files, │
│ BaseSettings subsystems)     │
├──────────────────────────────┤
│ Service Registry Layer       │
│ (Provider factories, services│
│ consume Config)              │
└──────────────────────────────┘
```

**Principles**:
- Deterministic overriding (CLI > explicit config file > `.chunkhound.json` > env > defaults) keeps runs reproducible and debuggable [9], [3].
- Pydantic `BaseSettings` subsystems provide strong typing, secret handling, and validation-as-code so downstream consumers receive clean, consumable dicts [11], [12].

**Key decisions**:
- Explicit `--config` or `CHUNKHOUND_CONFIG_FILE` to load JSON; no hidden auto discovery (removal noted in changelog) [3], [9].
- Standardize on `CHUNKHOUND_` prefix with `__` delimiters so nested sections are unambiguous in environment variables [4], [9], [11], [12].
- Delegate CLI exposure per domain via `add_cli_arguments` hooks so flags mirror config model fields and uphold precedence/testing expectations [6], [10], [11], [12].

## Precedence & Merge Logic
**Precedence chain**: CLI ≫ config file (explicit `--config` or `CHUNKHOUND_CONFIG_FILE`) ≫ local `.chunkhound.json` ≫ env ≫ defaults [9], [3].

**Merge engine**:
- `Config` resolves `target_dir`, merges sources via `_deep_merge`, instantiates embedded `EmbeddingConfig`/`LLMConfig`, and exposes `validate_for_command` to fail fast [9], [2].

**Key constants and helpers**:
| Name | Value | Purpose | Reference |
| --- | --- | --- | --- |
| `CHUNKHOUND_CONFIG_FILE` | File path | Explicit JSON config file override | `chunkhound/chunkhound/core/config/config.py:47` [9] |
| `target_dir` | CLI `--path` or project root | Anchors `.chunkhound.json` discovery for DB defaults | `chunkhound/chunkhound/core/config/config.py:59` [9] |
| `_deep_merge` | recursive dictionary merge | Preserves nested sections while honoring override order | `chunkhound/chunkhound/core/config/config.py:233` [9] |

## Core Algorithms
**Algorithm**: Configuration Precedence Merge [9]  
**Purpose**: Produce a single, typed `Config` instance with strict override hierarchy and metadata (e.g., `exclude_user_supplied`).  
**Pseudocode**:
```python
config_data = {}
target_dir = kwargs.pop("target_dir", None) or deduce_target_dir(args)
config_file = args.config or env.CHUNKHOUND_CONFIG_FILE
if config_file.exists():
    config_data = _deep_merge(config_data, json.load(config_file))  # [9]
merge local .chunkhound.json into config_data if present          # [9]
config_data = _deep_merge(config_data, _load_env_vars())         # [9]
config_data = _deep_merge(config_data, _extract_cli_overrides(args))  # [9]
config_data = _deep_merge(config_data, kwargs)                   # [9]
config_data["target_dir"] = target_dir
config_data["embedding"] = EmbeddingConfig(**config_data["embedding"])  # [9]
config_data["llm"] = LLMConfig(**config_data["llm"])                    # [9]
return Config(**config_data)
```
**Complexity**: O(n) per source; each `_deep_merge` recurses only when both operands are dicts.  
**Rationale**: Explicit merging avoids implicit auto-detection issues called out in the migration guide [4]; CLI wins to support tests/automation, while kwargs support testing special cases [9], [15].

---

**Algorithm**: Environment Variable Aggregation [9], [11], [12], [13]  
**Purpose**: Collect nested `CHUNKHOUND_*` env vars (with `__` delimiters) and map them to domain configs via each `load_from_env`.  
**Pseudocode**:
```python
env_config = {}
if os.getenv("CHUNKHOUND_DEBUG"):
    env_config["debug"] = parse_bool()
for cls in [DatabaseConfig, EmbeddingConfig, LLMConfig, MCPConfig, IndexingConfig]:
    if cfg := cls.load_from_env():
        env_config[cls.__name__.lower()] = cfg
return env_config
```
**Supported examples**:
| Name | Value Format | Purpose | Reference |
| --- | --- | --- | --- |
| `CHUNKHOUND_DATABASE__PATH` | filesystem path | Override DB location | `chunkhound/chunkhound/core/config/database_config.py:130` [10] |
| `CHUNKHOUND_EMBEDDING__API_KEY` | secret string | Embedding provider credential | `chunkhound/chunkhound/core/config/embedding_config.py:84` [11] |
| `CHUNKHOUND_LLM__API_KEY` | secret string | LLM provider credential (required for non-local providers) | `chunkhound/chunkhound/core/config/llm_config.py:88` [12] |
| `CHUNKHOUND_MCP_MODE` | truthy flag | Suppresses stderr warnings during MCP launches | `chunkhound/chunkhound/core/config/settings_sources.py:57` [13] |
**Complexity**: O(1) per supported field per config class.  
**Rationale**: Delegating parsing to each `BaseSettings` subclass localizes env parsing and enforces the `CHUNKHOUND_` prefix and nested delimiter configuration in `model_config` [11], [12].

---

**Algorithm**: CLI Override Extraction [9], [6], [10], [11], [12]  
**Purpose**: Convert parsed CLI flags into structured override dictionaries, annotate user-supplied `exclude` lists, and ensure `--no-embeddings` toggles `embedding=None`.  
**Pseudocode**:
```python
overrides = {}
if args.debug or args.verbose:
    overrides["debug"] = args.debug or args.verbose
for cls in [DatabaseConfig, EmbeddingConfig, LLMConfig, MCPConfig, IndexingConfig]:
    if cls_overrides := cls.extract_cli_overrides(args):
        if cls is EmbeddingConfig and cls_overrides.get("disabled"):
            overrides["embedding"] = None
            overrides["embeddings_disabled"] = True
        else:
            overrides[cls_section] = cls_overrides
if indexing_exclude_supplied:
    mark_indexing_exclude_user_supplied()
return overrides
```
**Key flags**:
| Name | Flag(s) | Purpose | Reference |
| --- | --- | --- | --- |
| `--db` / `--database-path` | file path | Override `DatabaseConfig.path` | `chunkhound/chunkhound/core/config/database_config.py:100` [10] |
| `--embedding-api-key` / `--api-key` | secret string | Override embedding provider API key | `chunkhound/chunkhound/core/config/embedding_config.py:260` [11] |
| `--llm-utility-model` / `--llm-synthesis-model` | model names | Role-specific LLM tuning | `chunkhound/chunkhound/core/config/llm_config.py:370` [12] |
| `--no-embeddings` | flag | Disables embedding section entirely | `chunkhound/chunkhound/core/config/config.py:204` [9] |
**Complexity**: Linear in number of CLI flags defined across config classes.  
**Rationale**: Per-domain CLI extraction keeps field names consistent and lets `--no-embeddings` disable the subsystem while marking user intent via `embeddings_disabled` [9], [11].

## Component Relationships
```
CLI Parsers (mcp/run) ──┬──> Config.__init__ ──┬──> DatabaseConfig
                        │                    ├──> EmbeddingConfig ─────────┐
                        │                    ├──> LLMConfig ─────────────┐│
                        │                    ├──> IndexingConfig           ││
                        │                    └──> MCPConfig                ││
                        │                                                 ▼│
                        └──> Config.validate_for_command ─────────────────┘│
                                                                     Registry/Providers
```
- CLI commands parse flags via `add_config_arguments`, then pass namespaces to `Config` for merging and typed config instantiation [6], [7], [9], [14], [5].
- Settings sources (file loaders + CLI filtering) integrate at `Config`’s file detection stage; they are suppress-safety aware via `CHUNKHOUND_MCP_MODE` [13].

## Structure & Organization
- `chunkhound/core/config/`: typed models, factories, precedence engine; `Config` aggregates `DatabaseConfig`, `EmbeddingConfig`, `LLMConfig`, `IndexingConfig`, and `MCPConfig`, wiring `load_from_env`, `extract_cli_overrides`, and validation helpers [9], [10], [11], [12], [15].
- `settings_sources.py`: `BaseFileConfigSettingsSource`, format-specific loaders, and `create_config_sources`/`FilteredCliSettingsSource` for filtered CLI args + optional YAML/TOML/JSON files [13], [8].
- `api/cli/parsers/`: CLI coverage per config domain; commands such as `research` rely on `Config` to enforce validation before instantiating managers [6], [7], [5].
- `tests/CONFIG_TESTING_STRATEGY.md` and unit tests encode precedence and validation expectations [15], [16].

## Component Notes
- **Config (`chunkhound/chunkhound/core/config/config.py:24`) [9]**: Resolves `target_dir`, merges explicit `--config`, `.chunkhound.json`, env, CLI, and kwargs via `_deep_merge`, instantiates `EmbeddingConfig`/`LLMConfig`, and exposes `validate_for_command` [9], [2].
- **settings_sources (`chunkhound/chunkhound/core/config/settings_sources.py:1`) [13]**: Provides file-loading sources with MCP warning suppression plus `FilteredCliSettingsSource` and `create_config_sources` for filtered CLI and optional YAML/TOML/JSON inputs [13], [8].
- **DatabaseConfig (`chunkhound/chunkhound/core/config/database_config.py:1`) [10]**: Normalizes paths/providers, enforces LanceDB-specific options, wires CLI flags (`--db`, `--database-provider`) plus env vars with legacy support, and validates paths immediately [10].
- **EmbeddingConfig (`chunkhound/chunkhound/core/config/embedding_config.py:1`) [11]**: `BaseSettings` with `env_prefix="CHUNKHOUND_EMBEDDING_"`, validates rerank parameters (URL + base_url coherence), supplies CLI flags; `get_missing_config()` enforces API key rules for official endpoints and non-VoyageAI providers [11].
- **LLMConfig (`chunkhound/chunkhound/core/config/llm_config.py:1`) [12]**: Dual-model architecture with per-role overrides and provider-specific defaulting; `get_missing_config()` requires API keys for hosted providers; `get_provider_configs()` separates utility/synthesis configs for deterministic instantiation in `LLMManager` [12], [14], [16].
- **CLI parsers (`chunkhound/chunkhound/api/cli/parsers/common_arguments.py:31` [6], `chunkhound/chunkhound/api/cli/parsers/mcp_parser.py:1` [7])**: Register config flags (including `llm` flags for MCP) to keep CLI coverage aligned with the models referenced in the migration guide [4], [2].
- **Research command (`chunkhound/chunkhound/api/cli/commands/research.py:57`) [5]**: Consumes `Config`, triggers `EmbeddingManager` and `LLMManager`, and handles validation errors by pointing users to `CHUNKHOUND_*` env vars or `.chunkhound.json` [5].
- **LLMManager (`chunkhound/chunkhound/llm_manager.py:15`) [14]**: Uses `LLMConfig.get_provider_configs()` to build provider instances using resolved models, reasoning efforts, and extra Anthropic flags [14].

## Data & Control Flow
**Pipeline**:
1. **CLI parsing → Namespace**: `add_config_arguments` wires flags per config domain [6], [7].  
2. **Config file detection**: `Config.__init__` checks `--config`, `CHUNKHOUND_CONFIG_FILE`, then `.chunkhound.json` under resolved `target_dir`, raising JSON parse errors immediately [9], [3].  
3. **File merging**: `_deep_merge` combines file payloads and marks `indexing.exclude_user_supplied` to preserve user-supplied lists across merges [9], [15].  
4. **Environment aggregation**: `_load_env_vars` calls each subsystem loader so nested `CHUNKHOUND_*__*` vars land at the correct depth, including `CHUNKHOUND_DEBUG` parsing [9], [10], [11], [12], [13].  
5. **CLI overrides**: `_extract_cli_overrides` applies CLI atop env/file/defaults; `--no-embeddings` nulls `embedding` and sets `embeddings_disabled`; indexing excludes can be marked as user-supplied [9], [11].  
6. **Typed instantiation & validation**: `EmbeddingConfig` and `LLMConfig` instantiate to enforce provider-specific validation before `validate_config` (target dir/index/per-command rules) runs [9], [11], [12].  
7. **Consumers initialize**: Commands (e.g., `chunkhound research`) pass `config.llm` to `LLMManager` and `config.embedding` to embedding registries so misconfiguration is surfaced before service startup [5], [14].

## Design Patterns
- **Layered override chain**: CLI ≫ explicit config file ≫ `.chunkhound.json` ≫ env ≫ defaults, enforced via `_deep_merge` [9], [3]; avoids implicit auto-detection issues highlighted in the migration guide [4].
- **Pydantic typed models**: Subsystems inherit from `BaseSettings` with `model_config` controlling `env_prefix`, nested delimiters, `case_sensitive=False`, and `validate_default=True` [11], [12].
- **Validation-as-code**: `EmbeddingConfig.get_missing_config()` and `LLMConfig.get_missing_config()` raise early with explicit missing prerequisites (e.g., API keys, codex reasoning effort) [11], [12].
- **Provider factories + registry**: `LLMManager` consumes resolved provider configs and instantiates providers with model, API key, timeout, reasoning effort, and Anthropic flags [14], [5].
- **Filtered CLI settings source**: `create_config_sources` combines `FilteredCliSettingsSource` with format-specific loaders, enabling JSON/TOML/YAML sources without breaking CLI precedence [8], [13].

## Integration Points
- `api/cli/main.py` (indirect via [8]) constructs `Config`, revalidates before dispatch, and surfaces validation errors to CLI users [8].  
- Commands like `research` use `config.embedding`/`config.llm` to instantiate embedding providers and `LLMManager` [5], [14].  
- Parsers (`common_arguments`, `mcp_parser`) keep flags aligned with each `BaseSettings` subclass, supporting automation without requiring JSON files [6], [7].  
- Tests (`CONFIG_TESTING_STRATEGY.md`, `test_llm_config_per_role.py`) encode precedence flows and per-role logic (including reasoning effort) [15], [16].

## Key Findings
- Deterministic merge order plus explicit config-file loading prevents prior “magic auto-detect” behavior, improving reproducibility and failure clarity [3], [4], [9].
- Provider-related validations (API keys, codex reasoning effort, rerank URL/base URL constraints) are enforced before services initialize [11], [12].
- `Config` tracks user intent via `exclude_user_supplied` and `embeddings_disabled`, preventing later stages from silently overriding or re-enabling sections [9].
- Settings sources support JSON/TOML/YAML and filtered CLI args; `CHUNKHOUND_MCP_MODE` suppresses warnings for clean JSON-RPC contexts [13].

## Conclusion
- Centralized `Config` merge engine enforces explicit CLI/file/env precedence and carries metadata (`exclude_user_supplied`, `embeddings_disabled`) for predictable overrides [9].  
- Pydantic subsystems (`DatabaseConfig`, `EmbeddingConfig`, `LLMConfig`) independently load CLI/env inputs and validate provider contracts before service startup [10], [11], [12].  
- Layered settings sources (filtered CLI + JSON/TOML/YAML loaders) respect MCP warning suppression and standardize nested `CHUNKHOUND_` environment variables [13], [4].

## References

- [1] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/03-embedding-llm-managers.md` (2 chunks: L9-16, L41-45)
- [2] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/08-configuration-system.md` (16 chunks: L9-13, L11-23, L24-33, +13 more)
- [3] `chunkhound/CHANGELOG.md` (2 chunks: L407-414, L413-428)
- [4] `chunkhound/MIGRATION_GUIDE.md` (1 chunks: L20-29)
- [5] `chunkhound/chunkhound/api/cli/commands/research.py` (1 chunks: L57-84)
- [6] `chunkhound/chunkhound/api/cli/parsers/common_arguments.py` (2 chunks: L31-61, L39-59)
- [7] `chunkhound/chunkhound/api/cli/parsers/mcp_parser.py` (1 chunks: L1-25)
- [8] `chunkhound/chunkhound/core/config/__init__.py` (1 chunks: L1-31)
- [9] `chunkhound/chunkhound/core/config/config.py` (21 chunks: L1-23, L11-21, L24-44, +18 more)
- [10] `chunkhound/chunkhound/core/config/database_config.py` (2 chunks: L1-41, L91-128)
- [11] `chunkhound/chunkhound/core/config/embedding_config.py` (4 chunks: L1-23, L48-94, L71-108, +1 more)
- [12] `chunkhound/chunkhound/core/config/llm_config.py` (18 chunks: L1-33, L17-48, L34-66, +15 more)
- [13] `chunkhound/chunkhound/core/config/settings_sources.py` (4 chunks: L1-28, L57-84, L140-169, +1 more)
- [14] `chunkhound/chunkhound/llm_manager.py` (6 chunks: L15-41, L30-59, L60-88, +3 more)
- [15] `chunkhound/tests/CONFIG_TESTING_STRATEGY.md` (2 chunks: L4-19, L52-106)
- [16] `chunkhound/tests/unit/test_llm_config_per_role.py` (5 chunks: L1-33, L11-27, L30-55, +2 more)
