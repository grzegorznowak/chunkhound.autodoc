---
layout: ../layouts/DocLayout.astro
title: "Glossary"
description: "Definitions of common terms used across the docs."
---

This page defines canonical terms used throughout the documentation.

## Indexing Coordinator

The central conductor for discovery, parsing, chunk diffing, embedding, and cleanup. It balances throughput with correctness to keep embeddings fresh and searchable under real-time or batch workloads.

- Pages: [01-indexing-coordinator-batch-pipeline](/topics/01-indexing-coordinator-batch-pipeline/), [08-realtime-indexing-service](/topics/08-realtime-indexing-service/), [11-file-discovery-ignore-engine](/topics/11-file-discovery-ignore-engine/)

## Batch Pipeline

ChunkHound’s coordinated workflow for discovery, parsing, chunk diffing, embedding, and cleanup. It is designed to keep embeddings fresh and searchable under batch workloads.

- Pages: [01-indexing-coordinator-batch-pipeline](/topics/01-indexing-coordinator-batch-pipeline/)

## Adaptive worker pools

A throughput mechanism used by the indexing coordinator to scale work while maintaining correctness constraints. It is mentioned alongside ProcessPoolExecutor as part of balancing throughput against correctness.

- Pages: [01-indexing-coordinator-batch-pipeline](/topics/01-indexing-coordinator-batch-pipeline/)

## ProcessPoolExecutor

An execution mechanism referenced as part of the indexing coordinator’s throughput strategy. It appears in the context of balancing throughput against correctness controls.

- Pages: [01-indexing-coordinator-batch-pipeline](/topics/01-indexing-coordinator-batch-pipeline/)

## Per-file locks

A correctness control used in indexing to coordinate work safely at the file level. It is listed alongside atomic per-file transactions and ordered cleanup.

- Pages: [01-indexing-coordinator-batch-pipeline](/topics/01-indexing-coordinator-batch-pipeline/)

## Atomic per-file transactions

A correctness mechanism in the indexing pipeline that emphasizes atomicity at the file level. It is grouped with per-file locks and ordered cleanup.

- Pages: [01-indexing-coordinator-batch-pipeline](/topics/01-indexing-coordinator-batch-pipeline/)

## Ordered cleanup

A correctness step in the indexing pipeline intended to keep storage consistent as content changes. It is mentioned as part of the coordinator’s correctness safeguards.

- Pages: [01-indexing-coordinator-batch-pipeline](/topics/01-indexing-coordinator-batch-pipeline/)

## DatabaseProvider

A shared interface used by database providers such as DuckDB and LanceDB. SearchService also routes searches through shared components including DatabaseProvider.

- Pages: [02-database-providers-duckdb-lancedb](/topics/02-database-providers-duckdb-lancedb/), [04-search-service-single-hop-vs-multi-hop](/topics/04-search-service-single-hop-vs-multi-hop/)

## Serial execution model

A concurrency model used by all database providers as described in the provider contracts. It is presented as part of the shared provider behavior across DuckDB and LanceDB.

- Pages: [02-database-providers-duckdb-lancedb](/topics/02-database-providers-duckdb-lancedb/)

## DuckDB Provider

A DatabaseProvider implementation with documented responsibilities and flows. The providers page contrasts it with LanceDB’s contractual differences and constraints.

- Pages: [02-database-providers-duckdb-lancedb](/topics/02-database-providers-duckdb-lancedb/)

## LanceDB Provider

A DatabaseProvider implementation described with contractual differences from DuckDB. The providers page highlights provider-specific responsibilities and operational constraints.

- Pages: [02-database-providers-duckdb-lancedb](/topics/02-database-providers-duckdb-lancedb/)

## EmbeddingService

The service that drives the embedding lifecycle by filtering out chunks that already have vectors, batching work, and writing vectors back to storage. It includes token-aware batching and bounded concurrency controls.

- Pages: [03-embedding-service-batch-utilities](/topics/03-embedding-service-batch-utilities/)

## Token-aware batching

A batching approach used for embeddings (and referenced in deep research budgeting) that accounts for token limits. It appears as a key design theme for limits, cost controls, and budgeting.

- Pages: [03-embedding-service-batch-utilities](/topics/03-embedding-service-batch-utilities/), [05-deep-research-service](/topics/05-deep-research-service/)

## Bounded semaphore

A concurrency control used by EmbeddingService to stream token-aware batches. It bounds parallelism while embedding work progresses.

- Pages: [03-embedding-service-batch-utilities](/topics/03-embedding-service-batch-utilities/)

## optimization_batch_frequency

A trigger referenced by EmbeddingService to keep write throughput steady. It couples embedding work to live checkpointing metrics instead of racing ahead of persistence.

- Pages: [03-embedding-service-batch-utilities](/topics/03-embedding-service-batch-utilities/)

## SearchService

A routing service for semantic, regex, and hybrid searches through shared components so results include normalized metadata before delivery. It supports both single-hop and multi-hop strategies.

- Pages: [04-search-service-single-hop-vs-multi-hop](/topics/04-search-service-single-hop-vs-multi-hop/)

## Semantic search

One of the search modes routed by SearchService. It is grouped with regex and hybrid search under shared orchestration and normalization.

- Pages: [04-search-service-single-hop-vs-multi-hop](/topics/04-search-service-single-hop-vs-multi-hop/)

## Regex search

One of the search modes routed by SearchService. It is part of the shared orchestration that normalizes results before delivery.

- Pages: [04-search-service-single-hop-vs-multi-hop](/topics/04-search-service-single-hop-vs-multi-hop/)

## Hybrid search

A search mode routed by SearchService alongside semantic and regex search. It shares normalization and metadata enrichment paths.

- Pages: [04-search-service-single-hop-vs-multi-hop](/topics/04-search-service-single-hop-vs-multi-hop/)

## Single-hop

A SearchService strategy option used when selecting between single-hop and multi-hop. Strategy selection depends on embedding availability.

- Pages: [04-search-service-single-hop-vs-multi-hop](/topics/04-search-service-single-hop-vs-multi-hop/)

## Multi-hop

A SearchService strategy that includes seed, expansion, and reranking steps. Strategy selection depends on embedding availability.

- Pages: [04-search-service-single-hop-vs-multi-hop](/topics/04-search-service-single-hop-vs-multi-hop/)

## ResultEnhancer

A shared SearchService component used when routing searches. It is listed alongside DatabaseProvider and ContextRetriever as part of the shared path.

- Pages: [04-search-service-single-hop-vs-multi-hop](/topics/04-search-service-single-hop-vs-multi-hop/)

## ContextRetriever

A shared SearchService component used when routing searches. It contributes to producing enriched, normalized outputs for delivery.

- Pages: [04-search-service-single-hop-vs-multi-hop](/topics/04-search-service-single-hop-vs-multi-hop/)

## SingleHopStrategy

A strategy instantiated by SearchService for single-hop behavior. Strategy selection depends on embedding availability.

- Pages: [04-search-service-single-hop-vs-multi-hop](/topics/04-search-service-single-hop-vs-multi-hop/)

## MultiHopStrategy

A strategy instantiated by SearchService for multi-hop behavior. It aligns with the multi-hop approach of seed, expansion, and reranking.

- Pages: [04-search-service-single-hop-vs-multi-hop](/topics/04-search-service-single-hop-vs-multi-hop/)

## Reranking

A step explicitly called out in the multi-hop strategy: seed, expansion, and reranking. It appears as part of how multi-hop results are refined.

- Pages: [04-search-service-single-hop-vs-multi-hop](/topics/04-search-service-single-hop-vs-multi-hop/)

## Pagination

A SearchService concern addressed alongside filters and strategy consistency. It is part of the normalized metadata and delivery behavior.

- Pages: [04-search-service-single-hop-vs-multi-hop](/topics/04-search-service-single-hop-vs-multi-hop/)

## DeepResearchService

An orchestration layer that turns an agent query into a “research” product. It frames work as a breadth-first exploration tree with token-aware budgets and citations.

- Pages: [05-deep-research-service](/topics/05-deep-research-service/)

## Breadth-first exploration tree

The structure DeepResearchService uses to organize research as a breadth-first process. It is described as the framing used to produce traceable research.

- Pages: [05-deep-research-service](/topics/05-deep-research-service/)

## Token-aware budgets

A budgeting mechanism used by DeepResearchService to control resource flow. It is part of enforcing token-aware limits while exploring and synthesizing results.

- Pages: [05-deep-research-service](/topics/05-deep-research-service/)

## Citations

A synthesis output produced by DeepResearchService. It is described as part of a citation pipeline and used to keep steps traceable back to repository chunks.

- Pages: [05-deep-research-service](/topics/05-deep-research-service/)

## Follow-up questions

A DeepResearchService output that is generated and filtered during research. The service filters follow-up questions so each step remains traceable to the documented pipeline.

- Pages: [05-deep-research-service](/topics/05-deep-research-service/)

## Universal parser

A parser that implements CAST’s language-agnostic goal by translating per-language mapping hints into universal concepts. It normalizes source content and invokes Tree-sitter (or fallbacks) as part of parse_content.

- Pages: [06-universal-parser-cast-algorithm](/topics/06-universal-parser-cast-algorithm/), [07-language-mappings-concept-extraction](/topics/07-language-mappings-concept-extraction/)

## CAST

A language-agnostic approach used by the universal parser to keep AST-driven chunking compliant with language-specific boundaries. It is referenced alongside split/merge controls and operational constraints.

- Pages: [06-universal-parser-cast-algorithm](/topics/06-universal-parser-cast-algorithm/), [07-language-mappings-concept-extraction](/topics/07-language-mappings-concept-extraction/)

## Tree-sitter

A parsing engine invoked by the universal parser’s parse_content path. It is also referenced via TreeSitterEngine in the language mappings page.

- Pages: [06-universal-parser-cast-algorithm](/topics/06-universal-parser-cast-algorithm/), [07-language-mappings-concept-extraction](/topics/07-language-mappings-concept-extraction/)

## LanguageMapping

Per-language mapping implementations used by the universal parser together with TreeSitterEngine and CAST controls. They provide domain knowledge and mapping hints for concept extraction and chunking boundaries.

- Pages: [06-universal-parser-cast-algorithm](/topics/06-universal-parser-cast-algorithm/), [07-language-mappings-concept-extraction](/topics/07-language-mappings-concept-extraction/)

## prevent_merge_across_concepts

A mapping hint referenced as part of per-language controls used by the universal parser. It influences split/merge behavior to respect conceptual boundaries.

- Pages: [06-universal-parser-cast-algorithm](/topics/06-universal-parser-cast-algorithm/)

## UniversalChunks

AST-driven chunk outputs referenced as the target of normalization into consistent chunks with diagnostics, telemetry, and metadata. They support parity across languages for downstream services.

- Pages: [07-language-mappings-concept-extraction](/topics/07-language-mappings-concept-extraction/)

## ConceptExtractor

A component named in the language mappings page that participates in concept extraction and metadata flow. It appears as part of how concepts and metadata are produced for downstream use.

- Pages: [07-language-mappings-concept-extraction](/topics/07-language-mappings-concept-extraction/)

## Metadata flow

The flow of concept-related metadata such as concept type, language, node type, and hint flags produced during parsing. It is emphasized as part of ensuring parity across supported languages.

- Pages: [07-language-mappings-concept-extraction](/topics/07-language-mappings-concept-extraction/)

## Realtime Indexing Service

A service that layers watchdog observers and asyncio queues with the indexing coordinator to keep DatabaseServices aligned with live filesystem changes. It uses a bounded event_queue and deduplication in consumption.

- Pages: [08-realtime-indexing-service](/topics/08-realtime-indexing-service/)

## Watchdog observers

Threads used by the realtime indexing stack to observe filesystem changes and push normalized, filtered events into a bounded queue. They are part of keeping services aligned without overwhelming MCP.

- Pages: [08-realtime-indexing-service](/topics/08-realtime-indexing-service/)

## asyncio queues

A queueing mechanism used in the realtime indexing service to buffer filesystem events. The service routes events through a bounded event_queue for processing.

- Pages: [08-realtime-indexing-service](/topics/08-realtime-indexing-service/)

## event_queue

A bounded queue (1,000 entries) used by the realtime indexing service to hold normalized, filtered filesystem events. Consumption deduplicates and routes events before processing.

- Pages: [08-realtime-indexing-service](/topics/08-realtime-indexing-service/)

## MCP stdio entry point

The single executable entry used by VS Code, Claude, and CLI tooling so integrations share validated configuration and a common tool registry. It is described as `chunkhound mcp stdio`.

- Pages: [09-mcp-server-tool-registry](/topics/09-mcp-server-tool-registry/)

## Tool registry

The registry through which MCP tools, schemas, and execution flow are organized. It is referenced as a core part of the MCP server initialization and execution path.

- Pages: [09-mcp-server-tool-registry](/topics/09-mcp-server-tool-registry/)

## Lazy imports

An integration safety measure referenced in the MCP server page. It appears in the context of keeping initialization and integration safe.

- Pages: [09-mcp-server-tool-registry](/topics/09-mcp-server-tool-registry/)

## Configuration precedence

The documented precedence and merge logic by which configuration flows from CLI flags, explicit files, and `CHUNKHOUND_*` environment variables into typed models. It helps agents reproduce merge logic and reason about divergences from auto-loading expectations.

- Pages: [10-configuration-system-settings-sources](/topics/10-configuration-system-settings-sources/)

## CHUNKHOUND_* environment variables

A settings source for configuration that feeds into typed Pydantic models. It is part of the configuration flow alongside CLI flags and explicit files.

- Pages: [10-configuration-system-settings-sources](/topics/10-configuration-system-settings-sources/)

## Pydantic models

Typed models used to validate and carry configuration before services like embedding managers or LLMManager start. They are the target of merging CLI, file, and environment sources.

- Pages: [10-configuration-system-settings-sources](/topics/10-configuration-system-settings-sources/)

## IgnoreEngine

A repo-aware ignore rules component in the discovery stack. It helps ensure every file that reaches an indexer or watchdog has passed through Git-aware gatekeepers.

- Pages: [11-file-discovery-ignore-engine](/topics/11-file-discovery-ignore-engine/)

## Git-aware gatekeepers

The repo-aware checks and ignore rules that shape discovery so only allowed files reach indexing, watchdog, or simulation flows. They are described as part of the discovery stack’s layered behavior.

- Pages: [11-file-discovery-ignore-engine](/topics/11-file-discovery-ignore-engine/)

## Setup wizard

A CLI onboarding flow referenced as part of how CLI commands, configuration, and provider onboarding fit together. It is grouped with validation and integration considerations.

- Pages: [12-cli-commands-setup-wizard](/topics/12-cli-commands-setup-wizard/)

## ProviderRegistry

A central wiring mechanism so MCP, CLI, and tests share the same provider registries, batching heuristics, and safeguards. Dependency injection is expressed through `ProviderRegistry.configure` folding Config into provider setup steps.

- Pages: [14-provider-registry-llm-manager](/topics/14-provider-registry-llm-manager/), [09-mcp-server-tool-registry](/topics/09-mcp-server-tool-registry/), [12-cli-commands-setup-wizard](/topics/12-cli-commands-setup-wizard/)

## LLMManager

A manager referenced as part of the centralized LLM and embedding wiring. It starts after configuration has been loaded into typed models and participates in shared provider setup and safeguards.

- Pages: [14-provider-registry-llm-manager](/topics/14-provider-registry-llm-manager/), [10-configuration-system-settings-sources](/topics/10-configuration-system-settings-sources/)

## Dependency injection

A design pattern explicitly referenced in the provider registry page via ProviderRegistry configuration and setup functions. It describes how Config is folded into provider and parser setup before services spin up.

- Pages: [14-provider-registry-llm-manager](/topics/14-provider-registry-llm-manager/)

## Usage tracking

A responsibility area called out in the provider registry and LLM manager page. It is grouped with monitoring and usage-aware safeguards.

- Pages: [14-provider-registry-llm-manager](/topics/14-provider-registry-llm-manager/)

## Defense-in-depth

The stated testing philosophy emphasizing real-world fidelity, deterministic fixtures, and layered coverage from unit to end-to-end. It is presented as a strategy to guard behavior at each layer before promotion.

- Pages: [15-testing-strategy-fixtures](/topics/15-testing-strategy-fixtures/)

## Deterministic fixtures

A testing approach that supports CI-friendly, fast, offline runs without live APIs. It is paired with fake providers and controlled harnesses for determinism.

- Pages: [15-testing-strategy-fixtures](/topics/15-testing-strategy-fixtures/)

## Fake providers

Deterministic provider implementations used so tests can run offline without live APIs. They are part of the suite’s controlled harness approach.

- Pages: [15-testing-strategy-fixtures](/topics/15-testing-strategy-fixtures/)

## End-to-end determinism

A testing goal described for MCP and subprocess flows. It is achieved through deterministic fixtures, fake providers, and controlled harnesses.

- Pages: [15-testing-strategy-fixtures](/topics/15-testing-strategy-fixtures/)
