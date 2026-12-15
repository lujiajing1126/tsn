# Porting Node APIs

Use the [inventory](../tools/node-compat/gaps.tsv) to find candidates and a differential test to establish behavior. The reference for the inventory is **Node v24.22.2 on Linux x86-64**. Node and TypeScript are development tools here. Programs compiled by tsn do not need them installed.

## Find a gap

```sh
npm ci --prefix tools/node-compat --ignore-scripts
node tools/node-compat/audit.mjs --list | grep -E 'fs/|fs\.ts|worker_threads'
node tools/node-compat/audit.mjs --check
```

The scanner parses TypeScript source without executing it. Each row represents one of three different observations.

| Row | What it means | What to check next |
| --- | --- | --- |
| module | A Node builtin outside the compiler registry or without an implementation file | Check aliases and platform constraints, then add a module and register it if needed. |
| export | A Node ESM name absent from the source module's value exports | Check re-exports, the default object and the bundled type declarations. |
| guard | A call to an unsupported helper or a direct unsupported throw | Inspect the branch. It may affect one option, a lazy module, or the whole API. |

The scanner excludes underscore-prefixed names and default exports. It counts aliases syntactically and recognizes forwarding helpers by name. It cannot infer runtime reachability, find every missing method or inspect native behavior. A guard may be shared or conditional. These counts cannot be combined into a coverage percentage. The checked-in snapshot omits line numbers so moving code has no effect. `--list` reports current lines and works on other hosts.

## Port and verify

1. Reproduce the user-visible operation on Node and tsn. Start with gaps that block a real program. Check Node's [library](https://github.com/nodejs/node/tree/v24.22.2/lib) and [tests](https://github.com/nodejs/node/tree/v24.22.2/test/parallel) at the same tag.
2. Port JavaScript behavior to TypeScript in `lib/node`. Reuse validators, existing stream implementations, and native operations. Preserve callbacks, result identity, error codes, cancellation and ownership. Record the upstream path, version and applicable [notices](../THIRD_PARTY_NOTICES.md). Check separately licensed dependencies individually.
3. If an API requires missing OS or VM facilities, isolate the smallest native operation. Keep unsupported branches visible until their semantics are implemented. For example, Worker needs isolated execution and message transfer. A successful import alone does not establish support.
4. Adapt upstream cases in `tests/v2`. Replace Node's private harness with public calls. Include failures, cleanup and edge cases. Add the test name to [test.sh](../tools/node-compat/test.sh). For a real application, also record the exact package version and command tested.
5. Compare stdout and require successful exits with timeouts. Review the inventory diff alongside the tests. The Linux x86-64 job of the manually dispatched CI workflow checks the snapshot and runs both backends.

```sh
# From the repository root with tsn built with Forge and its runtime libraries
bash tools/node-compat/test.sh
# Or run just one case with an installed compiler
TSN="$(command -v tsn)" bash tools/node-compat/test.sh v2_node_fs_vectors
node tools/node-compat/audit.mjs --write
git diff -- tools/node-compat/gaps.tsv
node tools/node-compat/audit.mjs --check
```

## Initial ports

| Surface | Node v24.22.2 sources | Differential tests |
| --- | --- | --- |
| Disconnected inspector sessions | [lib/inspector.js](https://github.com/nodejs/node/blob/v24.22.2/lib/inspector.js) | [The idle session test](../tests/v2/v2_node_inspector_idle.ts) checks the inactive URL, closing, disconnected commands, validation and main-thread errors. Opening an inspector or connecting a session throws `ERR_TSN_UNSUPPORTED`. |
| CommonJS resolver functions | [lib/internal/modules/helpers.js](https://github.com/nodejs/node/blob/v24.22.2/lib/internal/modules/helpers.js) | [The detached resolution test](../tests/v2/v2_compat_76_resolver_value/) checks the originating directory, function identity within a module, builtins, shadowed names and missing files. Runtime resolution requires the target files to remain available. |
| child_process.spawn with an IPC channel | [lib/internal/child_process.js](https://github.com/nodejs/node/blob/v24.22.2/lib/internal/child_process.js), [serialization.js](https://github.com/nodejs/node/blob/v24.22.2/lib/internal/child_process/serialization.js) | [JSON messages](../tests/v2/v2_node_child_ipc.ts), [channel lifecycle](../tests/v2/v2_node_child_ipc_lifecycle.ts), and [pending writes](../tests/v2/v2_node_child_ipc_pending.ts) cover a Unix parent spawning Node, large UTF-8 messages, backpressure, late listeners and disconnects. Advanced serialization, handle passing, fork and the tsn child side remain unsupported. |
| performance.eventLoopUtilization and perf_hooks.eventLoopUtilization | [lib/internal/perf/event_loop_utilization.js](https://github.com/nodejs/node/blob/v24.22.2/lib/internal/perf/event_loop_utilization.js), [test/parallel/test-perf-hooks-eventlooputilization.js](https://github.com/nodejs/node/blob/v24.22.2/test/parallel/test-perf-hooks-eventlooputilization.js) | [snapshots](../tests/v2/v2_node_elu.ts) checks aliases, getters, deltas and elapsed time. [Global access](../tests/v2/v2_node_elu_global.ts) covers startup, blocking and beforeExit. [Runtime waits](../tests/v2/rt/loop_03_elu.c) covers timer sleep, fd polling and ready events. |
| fs.readv, fs.readvSync, FileHandle.readv and writev | lib/fs.js, lib/internal/fs/promises.js, test/parallel/test-fs-readv.js | [vectors](../tests/v2/v2_node_fs_vectors.ts) covers Unicode split across views, positional and sequential reads, short reads, EOF, invalid arguments and closed handles |
| fs.watch with AbortSignal | lib/fs.js, test/parallel/test-fs-watch-abort-signal.js | [watch](../tests/v2/v2_node_fs_watch_signal.ts) checks abort before and after registration and manual close |
| stream.isDestroyed and util.isArray | lib/internal/streams/utils.js, lib/util.js | [predicates](../tests/v2/v2_node_stream_util_predicates.ts) checks stream state, non-streams, arrays and typed arrays |
| util.parseEnv | [lib/util.js](https://github.com/nodejs/node/blob/v24.22.2/lib/util.js), [src/node_dotenv.cc](https://github.com/nodejs/node/blob/v24.22.2/src/node_dotenv.cc), [lib/internal/errors.js](https://github.com/nodejs/node/blob/v24.22.2/lib/internal/errors.js), [test/parallel/test-util-parse-env.js](https://github.com/nodejs/node/blob/v24.22.2/test/parallel/test-util-parse-env.js), [test/fixtures/dotenv/valid.env](https://github.com/nodejs/node/blob/v24.22.2/test/fixtures/dotenv/valid.env) | [dotenv](../tests/v2/v2_node_util_parse_env/main.ts) checks exports, the upstream fixture, malformed lines, duplicate keys, property order, prototypes and argument errors |
| DNS error constants | [Shared values](https://github.com/nodejs/node/blob/v24.22.2/lib/internal/dns/utils.js#L336-L361), [promise exports](https://github.com/nodejs/node/blob/v24.22.2/lib/internal/dns/promises.js#L382-L416), [upstream assertions](https://github.com/nodejs/node/blob/v24.22.2/test/parallel/test-dns-promises-exists.js) | [DNS constants](../tests/v2/v2_node_dns_constants.ts) compares all 24 values across named imports, default exports and `dns.promises`, and checks object identity. |
| `process.ref` and `process.unref` | [Protocol dispatch](https://github.com/nodejs/node/blob/v24.22.2/lib/internal/process/per_thread.js#L531-L543), [upstream tests](https://github.com/nodejs/node/blob/v24.22.2/test/parallel/test-process-ref-unref.js) | [Reference hooks](../tests/v2/v2_node_process_ref.ts) checks symbol precedence, fallback methods, receivers and thrown errors. |
| `bytes` from `node:stream/consumers` | [Implementation](https://github.com/nodejs/node/blob/v24.22.2/lib/stream/consumers.js#L58-L60), [upstream tests](https://github.com/nodejs/node/blob/v24.22.2/test/parallel/test-stream-consumers.js) | [Byte streams](../tests/v2/v2_node_stream_bytes.ts) checks a plain `Uint8Array` result, mixed byte and UTF-8 chunks, empty streams and rejection identity. |
| `node:vm` contexts and scripts known at compile time | [lib/vm.js](https://github.com/nodejs/node/blob/v24.22.2/lib/vm.js) | [Literal scripts](../tests/v2/v2_node_vm_literal.ts) checks contexts, `DONT_CONTEXTIFY` globals, free names, `var` and function declarations, completion values, closures, `Script`, `runInNewContext`, `runInThisContext`, option errors, and code known only at run time that is `this` or one identifier. Tested with jsdom 31.0.1 (window creation) and 31.3.0 `runScripts: "outside-only"` and `"dangerously"` (inline `<script>` text is reported to the virtual console as unsupported). [examples/jsdom](../examples/jsdom/README.md) builds unmodified jsdom 31.0.1 and matches Node's output. |
| `fs.mkdtempDisposableSync` and `fs.promises.mkdtempDisposable` | [Sync implementation](https://github.com/nodejs/node/blob/v24.22.2/lib/fs.js#L3155-L3175), [Promise implementation](https://github.com/nodejs/node/blob/v24.22.2/lib/internal/fs/promises.js#L1916-L1947), [sync tests](https://github.com/nodejs/node/blob/v24.22.2/test/parallel/test-fs-mkdtempDisposableSync.js), [Promise tests](https://github.com/nodejs/node/blob/v24.22.2/test/parallel/test-fs-promises-mkdtempDisposable.js) | [Temporary directories](../tests/v2/v2_node_fs_disposable.ts) checks disposal symbols, repeated cleanup, directory changes, symlinks, invalid arguments and permission failures when running as a non-root user. |

Multiple read buffers use a temporary byte buffer and one native read, so peak temporary memory scales with their combined size. The callback and Promise variants use tsn's existing synchronous file operations with deferred delivery. The watcher test targets Linux. The predicate test accesses isDestroyed through the default object because some bundled Node declarations omit it. The comparison checks stdout, including error codes printed by the fixtures. It does not check warning text on stderr or thread-pool scheduling.

### Scope and type declarations

The DNS test compares exported constants without making network requests. It does not establish support for c-ares resolution. The process helpers delegate to the target object's hooks. Effects on event-loop liveness depend on the target's implementation.

For a directory returned by `mkdtempDisposableSync`, call `dir.remove()` or `dir[Symbol.dispose]()`. For the Promise API, use `await dir.remove()` or `await dir[Symbol.asyncDispose]()`. The fixture does not exercise automatic cleanup with `using` or `await using`. The Promise API wraps synchronous filesystem operations. Use UTF-8 paths, including file URLs or byte prefixes that round-trip through UTF-8. ASCII and Latin-1 output require an ASCII prefix. tsn rejects `encoding: "buffer"` before creating a directory, so the error can differ from Node's if creation would also fail.

For typed imports of `bytes` and the disposable directory APIs, use project-local Node 24 declarations such as `@types/node@24.19.4`. The bundled `@types/node@22.20.8` lacks these declarations. The tests use import-level suppressions and type assertions for those APIs while still calling the real exports.

## JavaScript entry points

`tsn check server.js` and `tsn build server.js -o server` select the specified JavaScript entry. The driver also accepts `.cjs` and `.mjs`. It enables `allowJs` for these entries and inherits the project's `checkJs` setting. [The driver regression](../tools/test-js-entry.sh) places a TypeScript file beside a JavaScript entry to verify which program actually runs.

In CommonJS, `const resolve = require.resolve` keeps the calling module's directory even after the function is passed to another file. Resolution returns a path or a builtin name. It does not execute JavaScript from disk. The [alias test](../tests/v2/v2_compat_77_resolver_binding/) covers reassignment through a second reference to the same loader. Modules that only call `require.resolve` directly with string literals keep compile-time resolution. Calls with options and `resolve.paths` remain outside this support.

When a CommonJS package calls `require('repl')` or names another known Node built-in that tsn does not implement, `tsn check` reports the direct literal call even inside an unused function. Native builds [throw an error](../tools/test-cjs-builtins.sh) with code `ERR_TSN_UNSUPPORTED` only when that call runs. This lets a package load without invoking an optional feature. Static ES module imports still require an implementation.

[Package export errors](../tests/v2/v2_npm_18_require_exports/) occur at the CommonJS call site. For example, a library can catch `ERR_PACKAGE_PATH_NOT_EXPORTED` when an optional entry is absent from the export map, then load another literal specifier. A null target blocks subsequent conditions. If a selected target names a missing file, the call throws `MODULE_NOT_FOUND`. [Feature probes](../tests/v2/v2_compat_78_loader_probe/) such as `typeof require.someExtension` inspect the wrapper function.

### Module cache

A direct `require.cache[key]` read can return the module record of a compiled CommonJS file, including its current exports during a circular load. An unloaded file has no entry. The [cache tests](../tools/test-cjs-cache.sh) exercise identity, keys with conversion side effects, replacement of exports, and failed initialization.

The compiler cannot expose an enumerable, mutable loader table. `tsn check` reports unsupported direct uses such as `Object.values(require.cache)` or deleting an entry. Native builds throw `ERR_TSN_UNSUPPORTED` if execution reaches those operations. Reads are also restricted when the wrapper passes `require` as a value, when using `createRequire`, and for JSON and ES module records. Do not rely on complete `module.parent` or `module.children` relationships.

### Testing a framework entry

The [with-cookies-next example at v16.5.1](https://github.com/vercel/next.js/tree/v16.5.1/examples/with-cookies-next) exposed the entry selection and loader cases above, as well as [a derived constructor that calls super inside an arrow](../tests/v2/v2_syn_32_arrow_super/). We ran `NEXT_PRIVATE_STANDALONE=1 node node_modules/next/dist/bin/next build --webpack` on Node 24.22.2 and tested `tsn build server.js -o native` in the generated standalone directory with a separate tsconfig enabling `skipLibCheck`.

The generated server compiles with Forge. Startup stops when Next.js tries to intercept `Module.prototype.require`, before it can serve requests. Separately, `tsn check` reports that the development cache helper enumerates cached modules. A separate static HTTP entry can exercise individual handlers and rendered page content without testing framework routing, client hydration or the standalone loader.
