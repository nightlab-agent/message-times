# Writer ownership

Each call to `register` creates a random UUID. The activation keeps that id
and its write queue in its closure, not at module scope or in session state.
It writes `stamps-<session id>--<writer UUID>.tsv`. Another activation has a
different target even when it resumes the same session. `/clear` keeps the
activation id, changes the session part, and discards the cleared conversation's
pending notes. UUID uniqueness is probabilistic; the host supplies `crypto.randomUUID`.

Only notes recorded by this activation enter its writer file. Other writers'
files, older per-session files and the original `stamps.tsv` are history and
are never rewritten. Reads merge duplicate row ids by earliest observation;
exact-time conflicts use the lexically smaller key. This is a deterministic
choice, not a claim to know which conflicting observation was correct.

Startup reads the newest 50 notes files, then all files for the current
session once its id is available. The first new note reads that session's
history again. Session membership includes the old per-session name and an
exact UUID suffix, so a similarly prefixed session does not own its days.
The original `stamps.tsv` supplies timestamps but has no session membership.
Memory and each writer file retain at most 5000 notes. Files are not compacted
or deleted; reading a frequently reloaded session's history grows with its
writer count. Another window's new notes become visible on the next history
read, without a live refresh of this window's drawing.

The 0.4.1 guard remains on the write target: a refused read with an existing
file or an inconclusive existence check prevents replacement. Pending notes
stay queued for the next note after a refused read or write. Writes within one
activation are serialized. The `.gitignore` is still written before notes.

This does not provide crash-safe replacement. The hook filesystem offers no
lock, rename or atomic replacement. A cut-short write can destroy earlier
rows in that writer's file. If the activation survives, its next note restores
what it still holds; an exit loses that recovery state. Other writer files
are untouched. Two older plugin versions can still race on their shared file.

# Evidence and remaining host checks

The after-read test in hooks/sessions.test.tsx was committed failing by design
(e177b29): it expected `u-1,u-2,u-x` and got `u-1,u-2`. It now checks the
new file layout's union, asserts the after-read interleaving fired, and draws
the peer's note after a resume. The same race in hooks/review-rendering.test.tsx, switched off in 0.4.1, runs again.

`sh tests/release.sh` runs native hook tests, validation, type checking, the
writer probe, checklist and version agreement. `sh hooks/review-midnight.sh`
checks the redraw boundary separately. `sh tests/writers-probe.sh` compiles
the actual module and calls it repeatedly in one Node module instance, with
separate engine adapters/stores and real temporary files. It checks repeated
rows, overlapping saves, an after-read competing write, another activation's
history, unchanged legacy history and partial-write recovery. Moving the UUID
to module scope makes this probe fail: one writer file instead of two.
The probe adapts state primitives and does not emulate engine hook budgets.

Not yet checked on a real host: two windows resuming one session,
including a last note from the peer between saves; a plugin reload making a
new writer file with the earlier times intact; and history read
from both `stamps.tsv` and an older `stamps-<session id>.tsv`, including day
separators where session ownership is known. Interrupted native writes, engine timeouts and cross-platform
filesystem behavior were not exercised here.

Separately, a real Claude Code window (2.1.312) did a prompt, a resume of the
same session, and another prompt: the first rows kept their times and the
folder held two writer files for the session. That is a resume, not any of
the three checks above.
