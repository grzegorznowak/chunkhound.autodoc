---
layout: ../../layouts/DocLayout.astro
title: "Realtime Indexing Service"
description: "The Realtime Indexing Service layers watchdog observers, asyncio queues, and the existing indexing coordinator to keep `DatabaseServices` aligned with live filesystem changes wi..."
order: 8
sourcePath: "/workspaces/deep_docs/chunkhound-55e68f4-high/chunkhound_topic_08_realtime-indexing-service.md"
scope: "chunkhound"
referencesCount: 11
---

## Overview

The Realtime Indexing Service layers watchdog observers, asyncio queues, and the existing indexing coordinator to keep `DatabaseServices` aligned with live filesystem changes without overwhelming MCP. Watchdog threads push normalized, filtered events into a bounded (1 000-entry) `event_queue`; `_consume_events` deduplicates and routes them; and `_process_loop` funnels work through `IndexingCoordinator.process_file(..., skip_embeddings=True)` so the database stays serialized and up to date while embedding work is deferred to later `generate_missing_embeddings()` passes. This keeps expensive LLM-heavy work off the hot path and batches it after parsing to preserve responsiveness under bursty edits [4][10][11].

## Responsibilities and key types

- **Filesystem monitoring**: `SimpleEventHandler` wires up to `watchdog.Observer`, normalizes paths, applies `config.indexing` include/exclude rules plus repo-aware gitignore overlays, and offloads events into the asyncio realm via `asyncio.run_coroutine_threadsafe`, isolating the blocking watchdog thread from MCP while guarding invalid or ignored files [4][11].
- **Event buffering and deduplication**: `RealtimeIndexingService.event_queue` buffers watcher tuples; `_recent_file_events` retains a 10 s history; and `_EVENT_DEDUP_WINDOW_SECONDS` (2.0 s) suppresses duplicate save bursts so editors emitting multiple callbacks don’t flood the system [11].
- **Debounce and pending tracking**: `add_file` tracks `pending_files` and `_pending_debounce` timestamps, delaying “change” events `_debounce_delay` (0.5 s) before forwarding to `file_queue`; `_debounce_tasks` are awaited during shutdown so no timers outlive the watcher [11].
- **Processing and coordinator handoff**: `_process_loop` confirms file existence, delegates to `IndexingCoordinator.process_file(..., skip_embeddings=True)`, flushes provider state, and enqueues prioritized “embed” jobs so runtime latency stays bounded while embeddings catch up asynchronously [10][11].
- **Cleanup and provider hygiene**: Directory deletions trigger `_cleanup_deleted_directory`, which relies on `provider.search_regex` and `delete_file_completely` to purge metadata that watchdog might miss, keeping datastore and disk views consistent [10][11].
- **Monitoring readiness gating**: `_setup_watchdog_with_timeout` tries `_start_fs_monitor` within 5 s, sets `monitoring_ready` on success, and on timeout/failure spins up `_polling_monitor` (1 s intervals up to 5 s) to guarantee coverage—ensuring MCP doesn’t begin scans before a live listener exists [11].

## Event handling and processing flow

1. **Observer → `event_queue`**: `SimpleEventHandler` remembers atomic moves, filters events using normalized include/exclude patterns, then enqueues `(event_type, Path)` tuples into `RealtimeIndexingService.event_queue`, respecting repo-aware ignore semantics—even when working outside a git repository [4][11].
2. **Deduplication and routing**: `_consume_events` awaits with 1 s timeouts, trims `_recent_file_events`, and routes creations/modifications to `add_file`, deletions to `remove_file`, and directories to cleanup routines; history trimming keeps memory bounded while preventing rapid retriggers [11].
3. **Debounced enqueue → processing loop**: `add_file` honors `_debounce_delay` to absorb editor thrash before pushing into `file_queue` with priority tags; `_process_loop` serializes database work, leverages the existing coordinator, flushes providers, and schedules embedding passes [10][11].
4. **Deferred embeddings**: Generated “embed” jobs reuse the coordinator to fill missing embeddings after parsing, keeping MCP responsive even if embeddings lag or fail intermittently [10][11].
5. **Poll and cleanup resilience**: `_cleanup_deleted_directory` reuses provider regex searches plus `delete_file_completely` to sweep directories that may have been deleted without watcher notice, ensuring deltas stay in sync [10][11].
6. **Monitoring-aware startup handshake**: `RealtimeIndexingService.start()` runs `_consume_events`, `_process_loop`, `_setup_watchdog_with_timeout`, and waits (up to 10 s) for `monitoring_ready` before allowing `DirectoryIndexingService.process_directory` to run, preventing races between live monitoring and initial scans [4][7][11].

## Readiness gating and MCP lifecycle integration

- MCP’s `_deferred_connect_and_start` in `MCPServerBase` lazily opens the database, instantiates `RealtimeIndexingService`, and lets watchdog setup occur without blocking RPC registration or client readiness; the deferred task waits on `monitoring_ready` before launching `_coordinated_initial_scan`, preserving MCP responsiveness while ensuring live events are tracked [4][7][9].
- `_coordinated_initial_scan` waits up to 10 s for the watcher to avoid races; even if the gate times out, the scan still executes so the index stays consistent while the watcher continues to come up [9].
- Background scan progress (`is_scanning`, timestamps, counters, and `_scan_progress`) documents when the watchdog stream took over versus when the fallback scan was active [9].
- Cleanup stops the realtime service before closing database connections so filesystem handles and watchdog threads wind down cleanly and MCP restarts without leftover observers [9].

## Operational constraints and instrumentation

- **Queue and debounce limits**: `event_queue` max size 1 000; `_pending_debounce` plus `pending_files` keep concurrency predictable; `_debounce_tasks` are cancelled on stop to avoid stray timers [11].
- **Timing heuristics**: `_EVENT_DEDUP_WINDOW_SECONDS`=2 s, `_EVENT_HISTORY_RETENTION_SECONDS`=10 s, `_debounce_delay`=0.5 s, watchdog setup timeout=5 s, observer join=1 s, and polling intervals (1 s for first 10 s, then 5 s) balance low latency with CPU/IO constraints [4][11].
- **Polling caps**: `_polling_monitor` yields every 100 files, aborts after 5 000 entries, and spaces sleeps from 1 s to 5 s so fallback scans stay responsive even in large trees without overwhelming MCP [11].
- **Thread safety**: Provider writes remain serialized through `SerialDatabaseProvider`; watchdog threads push into `event_queue`, while the `file_queue` and coordinator pipeline keep database updates single-threaded [11].
- **Instrumentation hooks**: `_debug_sink` forwards runtime events into `MCPServerBase.debug_log` when `CHUNKHOUND_DEBUG` is set, providing an audit trail of real-time activity without polluting normal flows [11].
- **Config alignment**: The CLI’s `target_path` flows through to `RealtimeIndexingService`, so watchers, polls, and background scans operate on the same root with the include/exclude semantics defined in `config.indexing` and refined by overlays like `chignore_file` and optional workspace gitignore fallbacks [2][4][9].

## Testing, reliability, and changelog context

- The testing strategy exercises event normalization, filtering, deduplication, atomic move handling, and queue enforcement to prove the watchdog–service pipeline tolerates thread races, busy editors, and polling fallbacks while keeping MCP responsive [3].
- The changelog credits non-blocking watchdog coordination and deferred startup as key improvements for live monitoring, emphasizing how the asynchronous readiness gate keeps MCP available even if the observer thread needs to wait before watching [6].

## Integration note

`RealtimeIndexingService` plugs into MCP’s CLI (`run` command) and server base so monitoring readiness, event queues, and processing loops exist before `DirectoryIndexingService.process_directory` begins, providing a live indexing stream that mirrors batch scans. `IndexingCoordinator` is reused for parsing, chunking, and embeddings via `process_file(..., skip_embeddings=True)` plus `generate_missing_embeddings()`, preventing duplication of logic while keeping latency low [4][7][10][11].

## References

- [1] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/06-deep-research-service.md` (2 chunks: L34-35, L45-64)
- [2] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/08-configuration-system.md` (2 chunks: L30-53, L128-133)
- [3] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/09-testing-strategy-fixtures.md` (5 chunks: L12-16, L12-13, L32-35, +2 more)
- [4] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/10-real-time-indexing-watchdog-integration.md` (27 chunks: L9-15, L11-26, L27-34, +24 more)
- [5] `chunkhound/.gitignored/session-handover-20251219-131350.md` (2 chunks: L36-57, L43-58)
- [6] `chunkhound/CHANGELOG.md` (3 chunks: L152-167, L152-164, L474-484)
- [7] `chunkhound/chunkhound/api/cli/commands/run.py` (6 chunks: L472-504, L505-537, L623-666, +3 more)
- [8] `chunkhound/chunkhound/api/cli/keyboard.py` (1 chunks: L1-46)
- [9] `chunkhound/chunkhound/mcp_server/base.py` (6 chunks: L179-202, L182-209, L197-197, +3 more)
- [10] `chunkhound/chunkhound/services/indexing_coordinator.py` (16 chunks: L222-265, L2039-2082, L2047-2085, +13 more)
- [11] `chunkhound/chunkhound/services/realtime_indexing_service.py` (32 chunks: L1-24, L71-108, L72-99, +29 more)
