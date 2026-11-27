# Spec 01 — `[CORE]` FinQL Engine, SQLite Store, Worker & Saga Orchestrator

- **Phạm vi:** `src/shared/*`, `src/server/db/*`, `src/server/finql/*`, `src/server/adapter/interface.ts`, `src/server/adapter/sandbox/sandbox-adapter.ts`, `src/server/engine/worker.ts`, `src/server/engine/saga-orchestrator.ts`, `src/server/engine/sse-hub.ts`, `tests/*`.
- **Tài liệu gốc:** [architecture.md](../../../docs/architecture.md), [task_list.md](../../../docs/task_list.md).
- **Invariants áp dụng:** Tuân thủ `.kiro/steering/architecture-invariants.md` và khóa biên `tsconfig.server.json`.
