# Project memory

## Product intent & audience

- Mobile/web chat application with per-chat message history, system events, reactions, replies, forwarding, editing, deletion, and read statuses.
- Backend REST API (`/api/v1/...`) plus WebSocket push; backend, data schemas, and mock data are treated as out of scope for frontend-only changes.

## Brand personality & voice

- Inferred: pragmatic, technically precise; assistant explanations are structured summaries of what was done and verified.

## Visual design & UX direction

- Unified chronological timeline per chat: messages and system events in one feed (previously separate lists).
- System events render as compact centered blocks inside the feed — no avatar or message bubble; icon + text (title + content) + timestamp, styled consistently with existing design.
- Upward-scroll pagination: first page 30 items, `before` cursor param, respect `has_more`, no overlapping in-flight requests, scroll position preserved on prepend.
- Chat switching resets feed, cursor, and pagination flags; stale in-flight requests are invalidated to prevent cross-chat message leakage.

## Decisions, constraints & rationale

- Timeline endpoint: `GET /api/v1/messages/{chat_id}/timeline`; response parsed via `items`, `next_cursor`, `has_more`; items tagged by `kind` (`message` | `notification`) with payload in `data`. Old `before_id` pagination removed.
- Deduplication keyed by `kind + id` across HTTP, WebSocket, and load-more.
- WebSocket events are appended into the same unified feed as `{kind, data}` without duplicates.
- Existing message component deliberately not rewritten; send/reactions/replies/forward/edit/delete/read-status behavior preserved.
- Deletion of historical pages can trigger chat re-cleanup — storage behavior was fixed for this edge case.
- Known pre-existing compile errors in profile and error-library files are intentionally left untouched.

## Open questions & assumptions

- Two regression tests were rewritten after incorrect assertions were found; confirm coverage is now accurate.
- Backend timeline API contract (cursor semantics, `has_more`) is assumed stable; not modified by frontend work.
- Original `.bolt/prompt` instructions were absent this turn; no explicit user constraints recorded.