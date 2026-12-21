# Shared transcript bodies (staging)

Run `node scripts/shared-transcripts/test.mjs` and `node scripts/test-chat-export.mjs`.
The isolated PGlite fixture models the row layout, a simplified branch loop and
a restrictive test policy. It does not simulate network latency, concurrent
PostgREST writers or the whole application. Benchmark numbers are median
execution times in milliseconds for nine ordered reads including a checksum.

Use a disposable restored Supabase project first. This is a manual migration.
The physical messages table moves to private.message_rows, keeping its OID,
FKs, policies and triggers. public.messages becomes a security-invoker view.
Future ALTER TABLE, FK, upsert and Realtime changes must target the physical
relation and keep the view writer in sync. Do not expose private through PostgREST.
Verify no public.messages Realtime subscriptions or publication, check PostgREST
schema reload and grants, and compare actual TXT files before enabling rollout.
Keep a restorable pre-change snapshot. Installation is transactional and takes
a table lock. Roll back failed staging runs by restoring the disposable clone.

1. Run install.sql as postgres. Verify export, archive anchors, summaries, rerolls,
   multichat mirroring, streaming, edits, detach and account deletion via the API.
2. Run `select private.queue_transcripts();` once outside peak hours. This hashes
   eligible branch/parent messages without returning any user text. Run
   `select private.backfill_transcripts(100);` in separate transactions with pauses
   until `select count(*) from private.transcript_pending;` is zero. Stop on errors.
   Queue entries contain only IDs. Each changed row is checked against its locked
   prior bytes and version. Re-run the queue safely if interrupted.
3. Compare ordered exports and generation hashes again. Verify cross-user RLS,
   concurrent edit versus branch and last-reference races with separate connections.
   Check pg_cron job inuchat-unused-transcripts (03:13 KST), or schedule
   `select private.sweep_transcripts();` daily if pg_cron is absent. Each run removes
   up to 500 orphans. Standard vacuum can reclaim dead tuples for reuse.
4. Check storage and query plans including RLS before production. No automatic
   deployment, historical conversion or deletion is performed by merging these files.

The 512-byte cutoff keeps short text inline. Newly completed large single-player
messages use immutable per-owner bodies. Existing singletons are promoted on
first fork. A fingerprint match alone never justifies discarding content.

## Read paths and measurements

Export and summary source retrieval use read_session_transcript in pages of 500.
The function checks ownership or multichat membership before looking up any
body. Keep this check aligned with the two messages SELECT policies. Only
PGRST202 (missing function during rollout) uses the original paginated read.
The generation RPC selects metadata under invoker RLS and resolves content
only inside the active, non-omitted CASE branch. The small message window and
locking queries keep their index-friendly single-relation view.

The test splits the installation at the generation optimization to compare
old and new context responses. Labels "before" and "after" measure the original
table and the compatibility view, NOT the export RPC. Export and summary source
benchmarks sum two 500-row reads and the final empty read, taking the median
of seven runs after warmup. They exclude client rendering, transport and LLM
latency. AI fixtures include 500 user turns, 480 summarized, with persona/hash
dependencies stubbed. Fork timing is a single synthetic copy loop, excluding
archive, billing and summary logic. Check production-like data separately.
