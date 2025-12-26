---
layout: ../../layouts/DocLayout.astro
title: "File Discovery & Ignore Engine"
description: "`chunkhound`’s discovery stack layers global configuration, repo-aware ignore rules, backend heuristics, and runtime instrumentation so every file that reaches an indexer, watch..."
order: 11
sourcePath: "/workspaces/deep_docs/chunkhound-55e68f4-high/chunkhound_topic_11_file-discovery-ignore-engine.md"
scope: "chunkhound"
referencesCount: 15
---

## Overview

`chunkhound`’s discovery stack layers global configuration, repo-aware ignore rules, backend heuristics, and runtime instrumentation so every file that reaches an indexer, watchdog, or simulation run has passed through the same Git-aware gatekeepers. Behavior is shaped by `chunkhound/core/config/indexing_config.py`, the `IgnoreEngine`/repo-aware helpers, the `indexing_coordinator` discovery flow, the real-time service wrappers, and the CLI simulation hooks, with tests proving parity with Git and guarding repo boundaries [2][3][4][5][6][7][8].

## Configuration Controls

- `IndexingConfig` exposes the knobs that feed every discovery step: `include_patterns`, `exclude_patterns`, `workspace_gitignore_overlay`, `workspace_gitignore_nonrepo`, `chignore_file`, plus the `discovery_backend` and `gitignore_backend` switches. These determine whether the scanner respects only `.gitignore`, overlays workspace root ignore lists across non-repo areas, or falls back to libgit2 helpers when available [4].
- Helpers such as `resolve_ignore_sources()` and `get_effective_config_excludes()` normalize source order, enforce `gitignore` priorities, inject default excludes (like `node_modules`), and surface sentinel-driven “gitignore-only” modes. Because the coordinator, real-time service, and CLI simulation all call the same helpers, inclusion/exclusion decision trees stay aligned regardless of entry point [3][4][5][6].
- CLI flags (e.g., `--nonrepo-gitignore`) toggle those config flags. Earlier validation (notably `validate_file_patterns` during CLI parsing) keeps malformed glob patterns out of the ignore engine so matching semantics remain predictable before intensive discovery begins [3].

## Ignore Engine Architecture

- `IgnoreEngine` normalizes file paths, compiles ordered `pathspec` rules, and returns `MatchInfo` so callers know which `.gitignore`/config source matched. `_collect_gitignore_patterns`, `_transform_gitignore_line`, and tree-pruning logic prevent unnecessary recursion when config excludes already block a subtree [8].
- `RepoAwareIgnoreEvaluator` wraps the engine per repository: `_detect_repo_roots` records Git roots, and `build_repo_aware_ignore_engine` instantiates an engine for each root, respecting workspace overlays when `workspace_root_only_gitignore` or `workspace_gitignore_overlay` are active. It also supports a libgit2 backend via `_try_build_libgit2_repo_aware` when `pygit2` is present, with logging to signal its absence [8].
- For parallel workers, `build_repo_aware_ignore_engine_from_roots` shares already-detected repo roots so each worker gets the same ignore context without re-scanning [8].
- Tests including `test_repo_aware_engine_parent_child_rules`, the broadened/nested/slash-anchor Git parity suites, and the optional libgit2 parity check ensure Git semantics across anchors, nested `.gitignore`s, and repo boundaries [11][12][13][14][15].

## Discovery Orchestration & Heuristics

- `IndexingCoordinator` caches ignore engines via `_get_or_build_ignore_engine`, keyed by root, ignore sources, `.chignore`, config excludes, backend, and overlay options. Caching keeps repeated scans lightweight while preserving deterministic matches for worker pools [5].
- Parallel discovery preloads the workspace `.gitignore`, repo roots (via `detect_repo_roots`), and overlays both config excludes and runtime additions like the database path itself so workers don’t descend into the database directory while honoring custom excludes [5].
- `_decide_backend()` chooses between `git_only`, `git`, and `python` based on whether the target contains Git roots or mixed directories; the resolved backend and rationale are exposed to the CLI to diagnose unexpected omissions [5].
- When Git enumeration runs (`_discover_files_via_git`), it issues `git ls-files` per repo, records stats (`_git_rows_*`, `_git_pathspecs`), applies include/exclude rules, and backs up into repo-aware Python walking for directories outside Git roots. If a repo fails to list files, it is skipped; `git_only` mode only falls back to Python walking if Git declared repos but returned zero entries, preventing fake `.git` directories from fooling the system [5].
- Sequential fallback (`_walk`) builds an ignore engine only after Git enumeration/parallel discovery, calling `walk_directory_tree` with the engine and, if nothing is returned, resorting to a conservative `os.walk` plus engine filtering to avoid losing files when traversal optimizations prune too aggressively [5].
- `_get_or_detect_repo_roots` caches root detection results (by directory and exclude set). `normalize_include_patterns` ensures a consistent order so multiple runs over the same space behave identically even if config ordering changes [5].

## Traversal Mechanics

- `scan_directory_files` and `walk_directory_tree` (in `file_patterns.py`) are the canonical discovery utilities, centralizing include/exclude processing, `ignore_engine.matches` hooks, prefix pruning, and repo boundary enforcement rather than distributing those concerns across CLI glue code [7].
- `walk_directory_tree` maintains `parent_gitignores`, a shared `pattern_cache`, and `include_prefixes`; prunes heavy directories (`HEAVY_DIRS`, e.g., `.git`, `node_modules`) before descending; removes excluded `dirnames` in-place; optionally sorts for locality; and skips entries matching pattern caches or aggregated gitignore rules up to the configured `root_directory`. Race conditions (deleted directories, permission errors) are ignored so the scan continues [7].
- `_summarize_include_patterns` precomputes allowed suffixes/names; `normalize_include_pattern` forces `**/` anchors for consistency. `should_include_file`/`should_exclude_path` use memoization to keep repeated checks fast; permission-related exceptions are caught and swallowed to avoid crashes during temporary IO failures [7].
- Repo-aware traversal halts gitignore aggregation at `root_directory`, ensuring nested repos don’t inherit parent `.gitignore`s. The `index --simulate` tests show: a parent `.gitignore` with `*.txt`, a child repo overriding it, and the `.chunkhound.json` sentinel forcing gitignore-only mode still allow `subrepo/keep.txt` to surface while sibling repos respect only their own ignores, preventing omissions from adjacent repositories [7][9][10].
- `walk_subtree_worker` (multiprocessing) rebuilds the shared walker and configures repo-aware ignore engines via `build_repo_aware_ignore_engine[_from_roots]`, carrying backend choices, `.chignore` overrides, config excludes, repo roots, and workspace overlay hints so parallel and sequential scans apply identical engine filtering before textual include/exclude filtering [7].

## Runtime Instrumentation

- `RealtimeIndexingService` lazily constructs a repo-aware ignore engine before evaluating include patterns, invoking `resolve_ignore_sources()`, `get_effective_config_excludes()`, the configured `.chignore` file, and `workspace_gitignore_nonrepo` so live filesystem events are filtered identically to the background scanner. Normalized include patterns, `should_include_file`, and language-based fallbacks align it with other listeners; `SimpleEventHandler` normalizes paths, applies config-derived ignores, deduplicates events, and enqueues only accepted files [2][6].
- The CLI `run _simulate_index` path exposes backend diagnostics (e.g., `_resolved_discovery_backend`, git stats) and, when a `.gitignore` is active but no repositories exist, rebuilds a workspace-root engine to reapply the workspace overlay so simulations mirror real discovery even if the coordinator selected a different backend [3].

## Test Coverage & Parity

- Git parity tests (`test_git_parity_broadened`, `test_git_parity_nested`, `test_git_parity_slash_anchor`) confirm the Python ignore engine matches `git check-ignore` across broad patterns, nested directories, re-includes, and slash-anchored rules [11][12][13].
- `test_libgit2_backend_parity` verifies the optional libgit2 backend (when `pygit2` is installed) behaves identically to Git, supporting the runtime backend toggle [14].
- `test_repo_aware_engine` proves ignores from parent repos don’t bleed into child repos with their own `.git` directories, validating repo-boundary logic [15].
- CLI simulation tests (`test_index_simulate_repo_boundary`, `test_index_simulate_sibling_repos`) exercise `index --simulate`, covering interactions among gitignore-only mode, overrides, excludes, and repository hierarchies [9][10].

## Operational Constraints & Surprising Omissions

- With `git` or `git_only` discovery, only tracked files plus unignored untracked files appear; newly created ignored items or files hidden by parent repo ignores remain concealed unless the Python walker runs. Git availability matters: `_discover_files_via_git` returns `None` on errors, forcing Python fallback, but silently skips repos that fail to list files [5].
- `workspace_gitignore_nonrepo=True` overlays the root `.gitignore` onto every non-repo directory; `workspace_gitignore_overlay` applies it across repos. Broad root patterns can hide large non-repo swaths or re-enter repo subtrees unless finely tuned, producing paths that behave differently inside vs. outside a Git repo [4][5].
- `resolve_ignore_sources()` defaults to `["gitignore"]`; sentinel values or `exclude_mode="gitignore_only"` make configuration excludes unreachable. `get_effective_config_excludes()` still injects built-in defaults (like `node_modules`) even in sentinel mode [4].
- The coordinator appends the database path under the target tree to config and runtime excludes, avoiding scanning its storage but also hiding real files alongside the DB. Cached repo roots and ignore engines are determined before worker processes start, so repos or `.gitignore`s created after detection are not seen until a later discovery refresh [5].

## References

- [1] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/09-testing-strategy-fixtures.md` (2 chunks: L32-36, L35-39)
- [2] `chunkhound/.gitignored/code_mapper_sites/chunkhound/src/pages/topics/10-real-time-indexing-watchdog-integration.md` (10 chunks: L11-26, L134-150, L169-175, +7 more)
- [3] `chunkhound/chunkhound/api/cli/commands/run.py` (8 chunks: L311-355, L467-488, L472-504, +5 more)
- [4] `chunkhound/chunkhound/core/config/indexing_config.py` (6 chunks: L214-231, L221-249, L463-480, +3 more)
- [5] `chunkhound/chunkhound/services/indexing_coordinator.py` (34 chunks: L236-278, L1837-1860, L1847-1879, +31 more)
- [6] `chunkhound/chunkhound/services/realtime_indexing_service.py` (5 chunks: L100-124, L109-127, L123-152, +2 more)
- [7] `chunkhound/chunkhound/utils/file_patterns.py` (2 chunks: L369-405, L523-561)
- [8] `chunkhound/chunkhound/utils/ignore_engine.py` (18 chunks: L32-49, L157-191, L189-223, +15 more)
- [9] `chunkhound/tests/cli/test_index_simulate_repo_boundary.py` (2 chunks: L1-33, L7-33)
- [10] `chunkhound/tests/cli/test_index_simulate_sibling_repos.py` (2 chunks: L1-40, L7-40)
- [11] `chunkhound/tests/ignore/test_git_parity_broadened.py` (1 chunks: L8-34)
- [12] `chunkhound/tests/ignore/test_git_parity_nested.py` (2 chunks: L41-80, L58-80)
- [13] `chunkhound/tests/ignore/test_git_parity_slash_anchor.py` (2 chunks: L26-55, L28-55)
- [14] `chunkhound/tests/ignore/test_libgit2_backend_parity.py` (2 chunks: L22-55, L28-55)
- [15] `chunkhound/tests/ignore/test_repo_aware_engine.py` (2 chunks: L1-27, L9-27)
