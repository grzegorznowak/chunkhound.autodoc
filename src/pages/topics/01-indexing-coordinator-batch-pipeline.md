---
layout: ../../layouts/DocLayout.astro
title: "Indexing Coordinator & Batch Pipeline"
description: "The Indexing Coordinator & Batch Pipeline is ChunkHound’s central conductor for discovery, parsing, chunk diffing, embedding, and cleanup. It balances throughput (adaptive worke..."
order: 1
sourcePath: "/workspaces/deep_docs/chunkhound-55e68f4-high/chunkhound_topic_01_indexing-coordinator-batch-pipeline.md"
scope: "chunkhound"
referencesCount: 11
---

## Overview
The Indexing Coordinator & Batch Pipeline is ChunkHound’s central conductor for discovery, parsing, chunk diffing, embedding, and cleanup. It balances throughput (adaptive worker pools, `ProcessPoolExecutor`) against correctness (per-file locks, atomic per-file transactions, ordered cleanup) to keep embeddings fresh and searchable under real-time or batch workloads [1][5][7][8].

## System Architecture
**Style**: Layered orchestrator that separates discovery → CPU-bound parsing → diff/store → IO-bound embedding while keeping database writes serial to preserve transactionality [3][5][7].

**Layers**:
```
┌─────────────────────┐
│ Discovery           │  DirectoryIndexingService resolves globs, thresholds, and skip logic before handing files to the coordinator [6].
├─────────────────────┤
│ Parse + Chunking    │  ProcessPoolExecutor workers run `process_file_batch` (timeout-aware, semaphore-limited) to emit `ParsedFileResult`s [5][7].
├─────────────────────┤
│ Diff + Store        │  IndexingCoordinator stores deltas per file, commits with checkpoints, and emits stats for progress hooks [3][7].
├─────────────────────┤
│ Embedding & Cleanup │  Coordinator filters empty chunks, drives EmbeddingService, and Cleanup/Realtime services reorder embeds→chunks→files to avoid referential violations [3][7][8].
└─────────────────────┘
```

**Principles**:
- Per-file atomicity plus chunk diff caching mean only changed slices re-embed, trading faster incremental runs for richer per-file bookkeeping [7].
- Dynamic batch sizing and worker caps (SMALL/MEDIUM/LARGE thresholds, `SAFE_MAX=32`, timeout-aware `MIN_BATCH`) constrain ParsePool growth while keeping throughput high [7].
- Single-threaded storage/cleanup ensures DB consistency; parallelism is confined to CPU-bound parsing, protecting providers like DuckDB from concurrency issues [3][5][7].

**Key decisions**:
- `IndexingCoordinator` assumes sole ownership of read→parse→chunk→store workflows, with `Database`/`SerialDatabaseProvider` delegating back to it to preserve legacy APIs [3][4][7].
- Worker counts auto-scale by file counts (<100 → ≤4, 100–999 → ≤8, ≥1000 → ≤16) but can be clamped by `max_concurrent` or default 32 when timeouts are active [2][7].
- Timeout-sensitive batches shrink to keep per-file wall time near 60 s (caps at `per_file_cap` and smaller `MIN_BATCH`), while single-file fast paths avoid `ProcessPoolExecutor` overhead entirely [7].
- Real-time ingestion foregoes embeddings while queuing “embed”-priority work, keeping watch loops responsive yet aligning embedding work with batch state via shared `IndexingStats` counters [5][8].

## Component Relationships
```
DirectoryIndexingService [6]
       ↓ (patterns, stats)
IndexingCoordinator [7]
 ┌─────┼─────┐
 │     │     ↓
 │     │  BatchProcessor worker pool [5]
 │     ↓
 │  DatabaseProvider (DuckDB/Serial) [3][4]
 │     ↓
 │  EmbeddingService + provider (generated via coordinator) [1][7]
 ↓
RealtimeIndexingService (skip_embeddings + embed queue) [8]
```

- Discovery & CLI layer feed `DirectoryIndexingService` (patterns, thresholds) and `RealtimeIndexingService` [6][8].
- `IndexerCoordinator` coordinates files parsed by `BatchProcessor`, stores diffs in `DatabaseProvider`, generates embeddings, and surfaces stats to all clients [3][7].
- Real-time flow reuses the same coordinator but queues embeddings explicitly, ensuring cleanup counters remain consistent with batch mode [5][8].

## Data & Control Flow
1. **Discovery input → directory scanner**: `DirectoryIndexingService` resolves include/exclude globs, applies `config_file_size_threshold_kb`, and either runs `_discover_files_parallel` or `_discover_files` to enumerate candidates, respecting gitignore overlays [6][7].  
2. **Change detection → filtered file list**: `_discover_files` batches metadata, computes hashes via `_compute_hash_with_fallback`, and only sends changed/new files plus optional `force_reindex` to the coordinator, counting skipped/timeout cases for tuning [7].  
3. **Batch parsing → `ParsedFileResult`s**: `process_file_batch` (via `ProcessPoolExecutor` if multiple files) runs per-file parse with language detection, config file filtering, timeouts (using `_parse_file_with_timeout` + `_timeout_semaphore`), and returns chunk payloads plus errors/skips [5][7].  
4. **Chunk diffing + storage → DB**: `_store_parsed_results` begins a transaction per file, diffs against `ChunkCacheService`, deletes stale chunk IDs, inserts added/modified chunks, records chunk IDs needing embeddings, commits (with `force_checkpoint=True` fallback), and increments progress counters [7].  
5. **Embedding generation → vector store**: `_generate_embeddings` filters empty normalized code (`normalize_content`), invokes the embedding provider, and writes vectors via `insert_embeddings_batch`, with retry logic for aborted transactions to keep semantic search inputs visible [7].  
6. **Cleanup & stats → downstream consumers**: directory/realtime services consume `IndexingStats` (cleanup_deleted_files/chunks, skipped_due_to_timeout, etc.), while DuckDB ordered cleanup (embeddings → chunks → files) prevents referential constraints [3][7][8].

## Core Algorithms
**Algorithm**: Adaptive Batch Parsing [7]  
**Purpose**: Spread CPU-bound parsing across ProcessPool workers without starving real-time responsiveness or exceeding timeouts.  
**Pseudocode**:
```python
cpu_count = os.cpu_count() or DEFAULT_CPU_COUNT
file_count = len(files)
timeout_s = config.indexing.per_file_timeout_seconds or 0.0
max_concurrent = config.indexing.max_concurrent or 0
if timeout_s > 0 and max_concurrent <= 0:
    num_workers = clamp(cpu_count, 1, SAFE_MAX=32)
else:
    num_workers = _calculate_worker_count(file_count, cpu_count)
    num_workers = clamp(num_workers, 1, max_concurrent or num_workers)
if file_count == 1:
    run process_file_batch inline with same config (timeout, thresholds)
else:
    dynamic_factor = 8 if timeout_s else 4
    batch_size = min(len(files), max(MIN_BATCH=16 if timeout_s else 128, ceil(len(files)/(num_workers*dynamic_factor))))
    if timeout_s > 0:
        batch_size = min(batch_size, max(4, int(60.0/timeout_s)))
    split files into batches and ProcessPoolExecutor(num_workers) run_in_executor(process_file_batch, batch, config_dict)
    collect batches via asyncio.as_completed and stream to storage
```
**Constants**: Worker thresholds (`SMALL_FILE_COUNT_THRESHOLD=100`, `MEDIUM_FILE_COUNT_THRESHOLD=1000`, caps {4,8,16}) plus `SAFE_MAX=32`, `MIN_BATCH` (16/128) [7].  
**Complexity**: O(N) for batching plus O(N log num_workers) for scheduling (each file parsed once; `ProcessPoolExecutor` adds overhead proportional to worker count).  
**Rationale**: Adapts parallelism to workload size/timeouts, avoids ProcessPool overhead for single files, and keeps parse latency bounded (~60 s per batch when timeouts enabled).

**Algorithm**: Chunk Diffing & Serial Storage [7]  
**Purpose**: Store only deltas per file and preserve existing embeddings while keeping transactions isolated.  
**Pseudocode**:
```python
for each result in parsed_results:
    begin transaction
    file_id = _store_file_record(...)
    new_models = [Chunk.from_dict(chunk_data, file_id=file_id) ...]
    if existing file:
        existing_chunks = db.get_chunks_by_file_id(file_id)
        diff = chunk_cache.diff_chunks(new_models, existing_chunks)
        delete modified/deleted chunk IDs
        insert added + modified chunk models
    else:
        insert all new_models
    stats["chunk_ids_needing_embeddings"].extend(new_ids)
    commit (force_checkpoint=True if commit raises TypeError)
    advance progress counters
```
**Constants**: Per-file locks (asyncio Locks keyed by resolved path); `force_checkpoint=True` fallback ensures embeddings become queryable [7].  
**Complexity**: O(F + C) where F files, C total chunks; chunk diff is linear over chunk counts, while database operations remain serial per file.  
**Rationale**: Keeps storage consistent (per-file rollback on failure), avoids re-embedding unchanged slices, and surfaces progress via `rich.Progress` by advancing after each file/batch.

**Algorithm**: Embedding Generation with Transaction Recovery [7]  
**Purpose**: Filter valid chunks, call provider, and insert embeddings even when concurrent failures occurred.  
**Pseudocode**:
```python
valid_chunk_data = [(id, chunk, normalize_content(chunk["code"])) for each chunk if normalized text]
if not valid_chunk_data: return 0
texts = [text ...]
embedding_results = await embedding_provider.embed(texts)
embeddings_data = [{"chunk_id": id, "provider": provider.name, "model": provider.model, ...} ...]
try:
    return db.insert_embeddings_batch(embeddings_data, connection=connection)
except Exception as e:
    if "transaction is aborted" in str(e).lower():
        db.rollback_transaction()
        return db.insert_embeddings_batch(...)
    else:
        raise
```
**Constants**: Filters empty text, enforces transaction cleanup before retrying, and logs max chunk sizes for debugging (uses `normalize_content`) [7].  
**Complexity**: O(M) where M is number of chunks needing embeddings; embedding_provider embed call dominates (IO-bound).  
**Rationale**: Guarantees transaction visibility (checkpointed embeddings) and handles aborted transactions to keep search-visible results even when worker threads encounter errors.

**Algorithm**: Timeout-aware File Batch Worker [5]  
**Purpose**: Parse individual files inside worker processes with per-file timeout/semaphore control.  
**Pseudocode**:
```python
for file_path, pre_hash in normalized:
    file_stat = os.stat(file_path)
    language = detect_language(file_path)
    if structured config and size > config_file_size_threshold_kb: mark skipped
    if timeout_s > 0 and file_size_kb >= timeout_min_kb:
        (status, payload) = _parse_file_with_timeout(...)
    else:
        parser = create_parser_for_language(...); chunks = parser.parse_file(...)
    append ParsedFileResult(status, chunks_data, content_hash=pre_hash)
```
**Constants**: `timeout_s` and `timeout_min_kb` pulled from coordinator-config (`per_file_timeout_seconds`, `per_file_timeout_min_size_kb`, default 128 KB), semaphore limited by `max_concurrent_timeouts` (<=32) [5][7].  
**Complexity**: O(1) per file parse, with extra overhead when timeouts spawn helper processes.  
**Rationale**: Keeps worker processes responsive (timeouts enforced) and tuned for config files, reducing risk of one slow file stalling the entire batch.

## Components
**Runtime roles**:
- **IndexingCoordinator** ([7]): orchestrates the parse→chunk→embed→store workflow, maintains per-file async locks (`_get_file_lock`), schedules `process_file_batch`, diffs via `ChunkCacheService`, commits with `force_checkpoint`, and drives `generate_missing_embeddings` with transaction recovery; also exposes stats and progress hooks plus cleanup triggers for `DirectoryIndexingService` and `RealtimeIndexingService`.  
- **BatchProcessor Worker** ([5]): runs inside `ProcessPoolExecutor`, enforces file-type filters and timeouts, handles detection via `detect_language`, and reports `ParsedFileResult` objects, using `_timeout_semaphore` to cap concurrent timeout children and logging durations for observability.  
- **DirectoryIndexingService** ([6]): entry point for CLI/MCP, resolves include/exclude patterns, streams files to the coordinator, records `IndexingStats`, and optionally triggers embedding passes while surfacing progress messages.  
- **RealtimeIndexingService** ([8]): reuses the coordinator with `skip_embeddings=True`, flushes the database when possible, queues follow-up “embed” work, and emits shared `IndexingStats` counters so realtime and batch consumers see consistent cleanup/timeouts data.  
- **Database & Providers** ([3][4]): the legacy `Database` wrapper and `SerialDatabaseProvider` delegate file/directory processing back to the coordinator, keeping file-level locking, atomic updates, and chunk/embedding batching while providing old APIs; providers log errors, enforce file existence, and propagate stats upward.

**Code organization**:
- `chunkhound/services`: `indexing_coordinator.py`, `batch_processor.py`, `directory_indexing_service.py`, `realtime_indexing_service.py` [5][6][7][8].
- `chunkhound/providers/database`: `serial_database_provider.py` and the legacy `Database` wrapper delegate operations back to the coordinator [3][4].
- `tests`: integration/unit suites validate deduplication and concurrency (dedup + consistency) [9][10][11].

## Constants
**Worker scaling & batches (IndexingCoordinator)**  
| Name | Value | Purpose | Location |
| --- | --- | --- | --- |
| `SMALL_FILE_COUNT_THRESHOLD` | 100 | Use ≤4 workers for small jobs to avoid overhead [7] | [7] |
| `MEDIUM_FILE_COUNT_THRESHOLD` | 1000 | Transition to higher caps for large repositories [7] | [7] |
| `MAX_WORKERS_SMALL_BATCH` / `MEDIUM` / `LARGE` | 4 / 8 / 16 | Hard caps per workload tier, preventing resource exhaustion [7] | [7] |
| `SAFE_MAX` | 32 | Upper bound when timeouts enabled and `max_concurrent` unset [7] | [7] |
| `MIN_BATCH` | 16 (timeout) / 128 (no timeout) | Smaller batches expose progress/timeouts; larger ones favor throughput [7] | [7] |

**Timeout & parse controls (Batch Processor)**  
| Name | Value | Purpose | Location |
| --- | --- | --- | --- |
| `per_file_timeout_seconds` | Configurable (default 0) | Wall-clock cap per file when size ≥ `per_file_timeout_min_size_kb` [5][7] | [5][7] |
| `per_file_timeout_min_size_kb` | 128 | Ensures small files bypass timeouts for efficiency [5][7] | [5][7] |
| `max_concurrent_timeouts` | min(num_workers*2, 32) | Semaphore count to prevent runaway timeout child processes [5][7] | [5][7] |
| `config_file_size_threshold_kb` | 20 (default) | Skip structured config files above threshold to avoid noisy embeddings [5][7] | [5][7] |

## Design Patterns
- **Async per-file locking (`_get_file_lock`)**: `IndexingCoordinator.process_file`/`_get_file_lock` [7]. Prevents concurrent modifications/race conditions on a single file; trade-off is memory for the lock map.
- **Chunk diff caching before storage**: `_store_parsed_results` uses `ChunkCacheService.diff_chunks` [7]. Re-embed only when content changed; trade-off is extra diff computation.
- **Timeout semaphore for parse workers**: `batch_processor._init_timeout_semaphore` gating `_parse_file_with_timeout` children [5]. Bounds simultaneous blocking child processes (max 32); trade-off is potential delays when many large files queue.
- **Single-file fast path bypassing `ProcessPoolExecutor`**: `_process_files_in_batches` when `len(files)==1` [7]. Eliminates pool overhead and broken pool errors; trade-off is a slightly different execution path while reusing `process_file_batch`.
- **Ordered cleanup (embeddings → chunks → files)**: DuckDB helpers referenced in [3], enforced by coordinator/cleanup sweeps [3][7][8]. Prevents referential integrity problems; trade-off is multi-phase cleanup sequencing.

## Integration Points
- **Directory CLI/MCP → `DirectoryIndexingService` → `IndexingCoordinator`**: Patterns and thresholds propagate into worker counts and timeouts [6][7].
- **`IndexingCoordinator` → `DatabaseProvider`/`SerialProvider`**: File/directory requests are delegated to keep DB writes serial and atomic [3][4].
- **Indexer → `BatchProcessor`**: CPU-bound parsing runs in worker processes; the coordinator streams results back via progress hooks [5][7].
- **Coordinator → EmbeddingService → Embedding Provider**: Missing-embedding passes filter by CLI excludes, token budgets, and provider metadata, and embeddings are inserted transactionally [1][7].
- **Real-time stream**: `RealtimeIndexingService` defers embeddings, queues “embed” priority work, and flushes the provider-backed DB when possible for immediate search visibility [8].

## Key Findings
- Deduplication tests (`test_lancedb_deduplication.py`) confirm rapid successive writes produce unique chunk IDs, indicating diff/store consistency under quick file updates [9].
- Database consistency tests (`tests/test_database_consistency.py`) assert chunk and embedding counts stay in lockstep after concurrent processing, demonstrating transactional safety plus embedding generation resilience [10].
- Reindexing workflow/unit tests (`tests/unit/test_reindexing_workflow.py`) exercise the file-locking path, ensuring repeated calls don’t corrupt results and that final chunk sets are populated [11].

## Summary
**Core innovations** (ranked):  
1. Adaptive worker scaling (SMALL/MED/LARGE thresholds + `SAFE_MAX`) and timeout-aware batching keep throughput predictable while surfacing progress every ~60 s when needed [2][7].  
2. Per-file diffing + atomic storage with per-file rollbacks preserves existing embeddings and ensures errors never leave partial state [3][7].  
3. Transactionally resilient embedding generation filters empties, retries aborted transactions, and ships stats compatible with downstream consumers, linking batch and realtime pipelines through shared counters [1][7][8].

**System essence**: ChunkHound layers discovery, parse, storage, and embedding into a synchronized choreography where only CPU-bound parsing runs in parallel while storage/cleanup remain serial; throughput is tuned through adaptive worker counts, timeout-aware batches, and fast single-file paths, while transactional embeddings and cleanup order protect downstream search consumers [3][5][7][8].

## References

- [1] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/01-indexing-coordinator-batch-pipeline.md` (7 chunks: L9-13, L15-16, L17-31, +4 more)
- [2] `chunkhound/CHANGELOG.md` (1 chunks: L106-120)
- [3] `chunkhound/chunkhound/database.py` (5 chunks: L1-29, L178-206, L181-187, +2 more)
- [4] `chunkhound/chunkhound/providers/database/serial_database_provider.py` (4 chunks: L369-400, L432-463, L444-468, +1 more)
- [5] `chunkhound/chunkhound/services/batch_processor.py` (1 chunks: L122-166)
- [6] `chunkhound/chunkhound/services/directory_indexing_service.py` (1 chunks: L1-41)
- [7] `chunkhound/chunkhound/services/indexing_coordinator.py` (40 chunks: L1-22, L73-110, L91-106, +37 more)
- [8] `chunkhound/chunkhound/services/realtime_indexing_service.py` (3 chunks: L722-759, L724-748, L733-768)
- [9] `chunkhound/tests/integration/test_lancedb_deduplication.py` (6 chunks: L21-21, L56-56, L91-91, +3 more)
- [10] `chunkhound/tests/test_database_consistency.py` (1 chunks: L250-285)
- [11] `chunkhound/tests/unit/test_reindexing_workflow.py` (2 chunks: L249-249, L264-284)
