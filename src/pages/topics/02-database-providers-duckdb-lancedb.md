---
layout: ../../layouts/DocLayout.astro
title: "Database Providers (DuckDB/LanceDB)"
description: "This page summarizes the database provider contracts for DuckDB and LanceDB, including the shared `DatabaseProvider` interface, the serial execution model used by all providers,..."
order: 2
sourcePath: "/workspaces/deep_docs/chunkhound-55e68f4-high/chunkhound_topic_02_database-providers-duckdb-lancedb.md"
scope: "chunkhound"
referencesCount: 24
---

## Overview
This page summarizes the database provider contracts for DuckDB and LanceDB, including the shared `DatabaseProvider` interface, the serial execution model used by all providers, and provider-specific responsibilities, constraints, and test coverage.

## Provider Contracts
- `DatabaseConfig` is the canonical source of persistence configuration: it declares available providers, DuckDB/LanceDB tuning (e.g., `lancedb_index_type`, `lancedb_optimize_fragment_threshold`), disk caps, and `get_db_path()` mapping workspaces to `chunks.db` or `.lancedb` depending on engine ([6]).
- `DatabaseFactory.create_services()` wires the provider registry to the requested concrete provider, re-registers embedding services, and keeps the legacy `Database` façade operating over the new service stack; callers that still use `Database` hand off into the injected provider/registry services ([8], [7]).
- The shared `DatabaseProvider` interface defines connection management, schema lifecycle, CRUD, and search hooks; DuckDB, LanceDB, and serial helpers implement the contract so higher layers can call providers interchangeably ([9], [18]).

## Serial Execution & Concurrency Model
- Every provider inherits from `SerialDatabaseProvider`, which normalizes directories, instantiates a `SerialDatabaseExecutor`, and funnels every storage call through `_execute_in_db_thread_sync`, enforcing a single-owner, single-threaded policy (“one database path = one executor thread”) ([16], [20]).
- `SerialDatabaseExecutor` is the one-worker thread pool: it materializes thread-local connections, tracks checkpoint counts, enforces `CHUNKHOUND_DB_EXECUTE_TIMEOUT`, and invokes `_executor_*` callbacks so each persistence call is serialized, bounded, and WAL/checkpoint-aware ([17], [3]).
- Shared documentation includes a mermaid flow showing that each provider call passes through the executor plus a provider-specific hook, keeping WAL/checkpoint handling and ownership deterministic across DuckDB and LanceDB ([3]).

## DuckDB Provider: Responsibilities & Flows
- `DuckDBConnectionManager` ensures the path exists, cleans stale WAL segments, reloads the VSS extension (HNSW acceleration), and retries via VSS recovery when WALs appear corrupted ([12]).
- Embeddings use dimension-specific `embeddings_{dims}` tables; `_executor_ensure_embedding_table_exists()` creates these tables on demand with fixed-length float columns, chunk/provider/model indexes, and vector indexes ([14], [3]).
- File/chunk upserts normalize paths, update metadata on collisions, and delete in reverse order (embeddings → chunks → files) to maintain FK integrity; serial writes flow through the executor, and staging tables support the documented 5 k-row chunks-per-transaction strategy before checkpoints ([14], [11], [3]).
- Embedding batches ≥50 drop HNSW indexes, split new vs existing chunk IDs, bulk insert or `INSERT OR REPLACE`, rebuild indexes, and wrap the sequence in a transaction that sets `preserve_insertion_order=false` and checkpoints ([13], [14], [3]).
- Semantic search chooses the correct dimension table by measuring query length, normalizes path filters (blocking traversal tokens and forbidding `LIKE` wildcard mismatches), uses DuckDB VSS `array_cosine_similarity`, and returns pagination metadata (`total`, `has_more`, `next_offset`) ([14], [3]).
- Similar chunk/embedding distance helpers reuse the same tables/indexes, convert distances to similarity, and guard filters to avoid traversal tokens ([14], [13]).
- Code Mapper notes that DuckDB currently lacks escaping for `%`/`_` in scope filters; the noted fix is to reuse LanceDB’s `_escape_like_pattern` so coverage stats and unreferenced-file lists match across providers ([1]).
- End-to-end tests such as `test_dynamic_expansion_real.py` run against the real DuckDB provider and cover pagination, search, and WAL-cleanup flows ([24]).

## LanceDB Provider: Contractual Differences
- When requested, the registry swaps in `LanceDBProvider` and passes the shared `EmbeddingManager` so dimension hints are available before schema creation ([18]).
- LanceDB uses Arrow schemas for `files` and `chunks`, keeps absolute paths, and ingests chunks via `merge_insert` with a scalar `chunks.id` index; this MVCC-friendly approach deduplicates fragments automatically and keeps chunk writes idempotent around compactions (including `when_matched_update_all()` updates) ([15], [3]).
- Embedding ingestion inspects existing schema, recreates the `chunks` table when dimensions change, appends missing columns, and merges new records; once ≥256 rows exist, `_executor_create_vector_index` creates the configured index (`IVF_HNSW_SQ`, `IVF_RQ`, etc.) only after a 1 000-embedding train threshold ([15], [3]).
- Semantic search uses `.search()`, deduplicates fragments, slices results manually for `offset` (no native offset), and rebuilds DuckDB-style dictionaries; it warns that path filtering is unimplemented ([15]).
- Regex/fuzzy search deduplicates and paginates in Python, looks up file paths through the `files` table, and exposes the same query surface as DuckDB to keep higher-level services provider-agnostic ([15]).
- Monitoring utilities (`get_stats`, `execute_query`, `optimize_tables`) include fallbacks around `to_pandas()` failures, fragment count exposure, and on-demand compactions ([15]).
- Integration tests (`test_lancedb_schema_optimization.py`, `test_lancedb_embeddings.py`) cover schema/dimension optimization and embedding read/write correctness when fixed dimensions are supplied ([23], [22]).
- Experiments indicate LanceDB can support 1 writer + N readers if each process uses `spawn` and its own connection, but ChunkHound still enforces the serial executor for production workloads ([21], [20]).

## Operational Constraints & Edge Cases
- Both providers must be accessed solely through `_executor_*` hooks; respecting documented batch thresholds (~5 k rows for DuckDB, ~1 k for LanceDB) and honoring `CHUNKHOUND_DB_EXECUTE_TIMEOUT` avoids WAL overload and checkpoint contention while ensuring deterministic cleanup ([3], [17], [20]).
- DuckDB path filters block traversal tokens and raise `ValueError` for dimension mismatches ([14], [13]).
- LanceDB’s deduplication guarantees after compaction and deferred index creation require callers to expect replayed chunk events and not assume unique chunk IDs until MVCC/compaction processes finish ([3], [15]).
- Operational signals include WAL cleanup logs, HNSW rebuild warnings, dedup/merge logs, and deferred index creation notifications ([3], [1]).

## References

- [1] `chunkhound/.gitignored/SESSION_SUMMARY_20251223-073355.md` (5 chunks: L7-8, L8-18, L8-13, +2 more)
- [2] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/01-indexing-coordinator-batch-pipeline.md` (2 chunks: L9-13, L31-32)
- [3] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/02-database-providers-duckdb-lancedb.md` (8 chunks: L9-10, L11-24, L24-29, +5 more)
- [4] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/03-embedding-llm-managers.md` (4 chunks: L9-16, L24-25, L35-39, +1 more)
- [5] `chunkhound/CHANGELOG.md` (2 chunks: L25-29, L91-105)
- [6] `chunkhound/chunkhound/core/config/database_config.py` (3 chunks: L1-41, L15-52, L80-125)
- [7] `chunkhound/chunkhound/database.py` (13 chunks: L1-29, L30-59, L53-78, +10 more)
- [8] `chunkhound/chunkhound/database_factory.py` (6 chunks: L1-32, L24-35, L31-65, +3 more)
- [9] `chunkhound/chunkhound/interfaces/database_provider.py` (4 chunks: L9-46, L80-119, L86-124, +1 more)
- [10] `chunkhound/chunkhound/providers/database/duckdb/__init__.py` (3 chunks: L1-5, L3-3, L5-5)
- [11] `chunkhound/chunkhound/providers/database/duckdb/chunk_repository.py` (4 chunks: L1-47, L3-13, L16-60, +1 more)
- [12] `chunkhound/chunkhound/providers/database/duckdb/connection_manager.py` (5 chunks: L21-46, L36-76, L47-92, +2 more)
- [13] `chunkhound/chunkhound/providers/database/duckdb/embedding_repository.py` (25 chunks: L70-104, L82-115, L94-115, +22 more)
- [14] `chunkhound/chunkhound/providers/database/duckdb_provider.py` (15 chunks: L1-20, L41-80, L50-68, +12 more)
- [15] `chunkhound/chunkhound/providers/database/lancedb_provider.py` (5 chunks: L1-32, L121-151, L680-710, +2 more)
- [16] `chunkhound/chunkhound/providers/database/serial_database_provider.py` (6 chunks: L1-32, L24-54, L149-179, +3 more)
- [17] `chunkhound/chunkhound/providers/database/serial_executor.py` (6 chunks: L1-32, L60-96, L78-99, +3 more)
- [18] `chunkhound/chunkhound/registry/__init__.py` (27 chunks: L90-119, L104-142, L107-121, +24 more)
- [19] `chunkhound/chunkhound/services/indexing_coordinator.py` (3 chunks: L111-132, L121-146, L1675-1727)
- [20] `chunkhound/operations/database_concurrency.md` (6 chunks: L3-4, L7-10, L10-17, +3 more)
- [21] `chunkhound/operations/experiments/lancedb_concurrency_probe.py` (1 chunks: L279-316)
- [22] `chunkhound/tests/integration/test_lancedb_embeddings.py` (1 chunks: L74-109)
- [23] `chunkhound/tests/integration/test_lancedb_schema_optimization.py` (1 chunks: L1-33)
- [24] `chunkhound/tests/test_dynamic_expansion_real.py` (1 chunks: L30-62)
