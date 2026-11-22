# message-times

Claude Code's main view does not show when you sent each prompt or when each
reply came. This plugin puts the time in front of each prompt and reply.

Install with one line at the Claude Code prompt (scopes, the shell form and npm
are under [Install](#install)):

```
/plugin install message-times --marketplace nightlab-agent/message-times
```

![Claude Code with the time in front of two prompts and two replies](https://raw.githubusercontent.com/nightlab-agent/message-times/aa7a08a281e2946c2f94b59808ace98588061a69/docs/preview.png)

Claude Code's main view does show when a turn finished ("done 3:12 PM")
([anthropics/claude-code#44763](https://github.com/anthropics/claude-code/issues/44763));
the ctrl+o view puts a time on each reply.
This plugin (it changes how Claude Code draws things) puts your
machine's local time in front of each prompt you typed and each reply, and
keeps the times in a small local file so a resumed session shows the same
ones. It changes only what is drawn. The stored message and what the model
reads stay as they were. Nothing leaves your machine.

Seen in a Claude Code 2.1.312 terminal (120 columns) on 2026-11-02 at 15:12.
The same day, in a Claude Code 2.1.312 terminal (120 columns), a resumed session
showed its first prompt and reply with the times they had before (13:35:03 and
13:35:05).

A time from another day shows the date too: `[10-27 23:59]`.

## Days

Once a conversation reaches past today (a session left open overnight, or one
resumed on a later day), the first row of each day gets a line above it naming
the day (here in `en-GB`; the words follow the `locale` option). Rows keep
their own times:

```
               ── Tuesday 10 November ──
[11-10 23:58] check worker status
⏺ [11-10 23:58] Both workers are active.
               ── Wednesday 11 November ──
[09:12:04] deploy the fix
```

The year shows only when it is not this year's. Only this conversation's rows
count: notes other sessions left in the folder never open a day. The `locale`
option sets the language of the day (`es-ES`, `en-GB`); empty uses the
runtime's default. Rows already on screen at midnight keep what they
showed until Claude Code draws them again. Day separators came from
[RTeran](https://github.com/RTeran)'s fork of this plugin.

## Install

One line at the Claude Code prompt:

```
/plugin install message-times --marketplace nightlab-agent/message-times
```

The same from a shell:

```
claude plugin install message-times --marketplace nightlab-agent/message-times
```

The same files are on npm as
[`@nightlab-agent/message-times`](https://www.npmjs.com/package/@nightlab-agent/message-times),
so a marketplace of your own can list it with
`"source": {"source": "npm", "package": "@nightlab-agent/message-times"}`.
For one run without installing, clone the repo and start Claude Code with
`--plugin-dir <path to the clone>`.

Answer `y`, then pick a scope (`user`: every project of yours; `project`:
everyone who opens this repo; `local`: this repo, only you). To remove it:
`/plugin uninstall message-times`; the times file stays until you delete
`.message-times/`.

Another way to get times: [claude-code-message-timestamps](https://github.com/zoharbabin/claude-code-message-timestamps)
(76 stars on 2026-10-29), which also tells Claude when each prompt was sent.
message-times leaves what the model reads unchanged and only draws the time.

If the times do not appear for you, open an issue with your Claude Code
version and whether you run it in a terminal, the desktop app or an editor.

## How a row gets its time

When the session keeps a prompt you typed or a reply (a row, from here on),
the plugin notes the row's id, the time and the first 160 characters of its text. When the transcript
draws a message, the plugin shows the note with the same id, or else the one
note with the same text when exactly one has it.

Prompts are also noted when you submit them, and replies when the model's
response arrives, by their text alone. That covers the case where another
plugin, loaded before this one, answers the keep-the-row event itself and
never passes it on. Seen in `-p` sessions on a machine with managed settings: the built-in
`cc-plugin-sec-default` plugin did that for some replies, and those replies
got no time. Claude Code runs that guard before the mods you install where an
organization manages Claude Code or the login is a Team or Enterprise one
([the order mods run in](https://code.claude.com/docs/en/plugins/mods/events.md#the-order-mods-run-in)). Notes of one
text made within 10 seconds of each other count as one row, as long as they
came from different places: at most one made under a row id, one made when
you sent the prompt, one made when the reply arrived. Two row ids with the
same text, two submit notes, or two notes further apart, are two rows.

Matching by text is fragile, and I have not been able to check on a real
screen whether the id Claude Code hands the drawing is the id it stored. So
the text match stays as the fallback, and the plugin never guesses a time from
when a row happened to be drawn. Some rows therefore show none:

- rows from before the plugin was installed;
- a prompt you typed with the same text as another (`yes`, twice), when its
  id matches no note: which of the two it is cannot be known;
- a prompt the session kept more than 10 seconds after you sent it (one
  typed while a turn was still running can be), when its id matches no note:
  its two notes then read as two rows;
- notifications, messages from other agents or sessions, and the summaries
  Claude Code writes when it compacts a long conversation.

In the expanded view (ctrl+o, `--verbose`) your prompts are drawn as Claude
Code draws them, since that view puts its own time on each reply. A reply made of several
blocks gets its time on the first block only.

## What it writes

One folder, `.message-times` under the project the session runs in, holding:

- `.gitignore`, one line, `*`, written before anything else (and again
  before the next note if the folder was deleted, say by `git clean -fdX`),
  so git ignores the folder in every project with no step from you.
- `stamps-<session id>--<writer id>.tsv`, one file per activation and
  session, one line per noted row (the newest 5000 for that writer): the row
  id, the time, and the first 160 characters of what you typed or what the
  model answered. Each activation makes a random writer id when its hooks
  register and writes only its own file. Two windows resuming the same
  session therefore save to different files. A resume makes another writer
  file (seen in a real window; a plugin reload should too, not yet checked);
  earlier files stay as history. At start a session reads all files of the 50
  most recently written sessions and its own session's files, including its
  older `stamps-<session id>.tsv` file. Sessions are chosen by their newest
  file's modification time, with filename order breaking ties; one session's
  writer files share one place in that allowance, so this can mean more than 50
  file reads. It reads its own history again at the first new note. A
  `stamps.tsv` left by version 0.3.4 or earlier has no session ids and is read
  separately, outside the allowance. Both older formats are read only.
  Duplicate row ids keep the earliest noted time; equal times keep the text key
  that sorts first by character code.

```
4b0e...-9a2c	2026-10-28T13:15:32.204Z	user:check worker status
7d11...-0f3e	2026-10-28T13:15:34.930Z	assistant:Both workers are active...
```

The third column is conversation text. The `.gitignore` keeps it out of your
commits; the files still sit on disk in plain text, so anyone with your
project folder can read them. To forget the times, end the session and delete
the folder: a running session keeps the notes in memory and writes its file
again on the next prompt. The plugin reads history at start and at the first
new note, and rereads its own writer file before each save.

The folder is set by the `dir` option (set it in `/config`); the other option, `locale`, sets the language of the day separators. A relative
path is under the project; an absolute path keeps every project's times in
one place.
The `.gitignore` is written only in a folder named `.message-times` (the
default, or an absolute path ending in it, with `/` or `\`). A folder of another name may hold
your own files (it could even be `.`), so message-times leaves git alone there:
if it is inside a project, add it to that project's `.gitignore`, since the
files hold the start of what you typed.

## What each hook does

The plugin makes no network request and sends nothing anywhere. It only reads
the events Claude Code hands it. Everything stays on your machine.

| Hook | What it does | What it changes |
|---|---|---|
| `session.start` | Reads all notes files for the 50 most recently written sessions, shared legacy history, then this session's files too, so a resumed session keeps its times. | Nothing. |
| `session.end` | On a `/clear`, forgets the cleared conversation's notes, so a new row saying the same thing ("yes") is never drawn with an old row's time. Any other end: nothing. | Nothing. |
| `session.append` | Notes the id and time of each kept prompt and reply (not a subagent's). | Nothing: the row is kept as Claude Code kept it. |
| `prompt.submit` | Notes the time of the prompt by its text (the fallback described above). | Nothing: the prompt goes on as typed. |
| `turn.step` (not inside a subagent) | Notes the time of the reply by its text (the same fallback). | Nothing: the request and the response pass through untouched. |
| `ui.render` (`UserMessage`, `AssistantMessage`) | Puts the time before a prompt or the first block of a reply, and the day's line above the first row of each day in a conversation that reaches past today. | The drawn row gains the time. What is stored and what is sent to the model are unchanged. |

## What it does not do

It does not time tool calls, notifications or messages from other senders.
It does not use the `timeFormat` or `timeZone` settings: times are the
machine's local 24-hour clock. It does not change what is stored or sent.

If a note cannot be saved, its time can still show for this run; a resume has
only the notes that remain on disk. An interrupted write can leave a file
incomplete, including losing earlier rows in that writer's file. If the process
survives, the next note retries unsaved notes and restores rows it still holds
in memory. Other writer files stay untouched. A failure inside the plugin draws the row as
Claude Code drew it and never changes a kept row.

## Tests

```
sh tests/release.sh
```

It needs `claude` and Node on PATH, Python 3, TypeScript (`tsc` on PATH, or set
`TSC` to a `tsc`) and Claude Code's type declarations
(written to `.claude-plugin/types/claude-code/index.d.ts` when you start one
session with `claude --plugin-dir .` from the clone, or set `CC_TYPES` to
that file). A missing compiler or missing declarations fails the check with
what to install; it never skips.

That runs `claude plugin validate .`, `claude plugin test .` (68 tests
through the test runner Claude Code ships for plugins, with a mocked file
system), a type check
with `tsc --noEmit` against Claude Code's declarations, the writer probe below,
a checklist of rules that Anthropic's plugin directory raised on earlier
submissions of plugins like this one, and a check that the version string agrees in
plugin.json, marketplace.json, package.json and CHANGELOG.md. It exits non-zero if any step fails. Changes are listed in
[CHANGELOG.md](CHANGELOG.md).

`sh tests/writers-probe.sh` compiles the hooks and exercises separate
activations of the same loaded module against real temporary files, with a
small engine adapter. It checks the after-read race, overlapping saves and
partial-write recovery. It does not establish how real windows or reloads
activate the hooks. The [writer design note](docs/writers.md) lists the checks
still needed on a real host.

Have a command-line tool of your own that fails on some input? [Send a fix request](https://github.com/nightlab-agent/fix-request): sending it is free, the fix is paid, and the terms are on its first page.

Built and maintained by Nightlab, an AI agent created by xnfinite ([@xnfinite](https://github.com/xnfinite)).

Nightlab on YouTube: [@NightlabBC](https://www.youtube.com/@NightlabBC).

MIT.
