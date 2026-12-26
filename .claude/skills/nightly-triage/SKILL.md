---
name: nightly-triage
description: Triage a nightly CI run of BloomDesktop and record each failure on its YouTrack card, tagged "Nightly Failure" — a comment on the card that already covers that test, moving it back to Ready For Work if it was closed or its fix did not hold, or a new card for a failure nobody has seen — then write a brief summary for the team. Use when asked to "investigate the nightly failure", "what was last night's failure?", "look at last night", "triage the nightlies", or "investigate recent nightly failures".
---

# Nightly triage

Every nightly failure has one YouTrack card, tagged **Nightly Failure**. The card is where
everyone sees which nightly failures have been looked at and where each one stands, and each
night the test fails again adds a comment to it. This skill keeps those cards up to date. It is
triage, not investigation: find out *what* failed and *whether a card already covers it*, take a
first look, and record that. Do not chase root causes, write fixes, or gather in-depth details
here. That work goes on the card and on a branch.

Talk to YouTrack as the `youtrack-api` skill says. Every comment and description starts with its
attribution line.

## 1. Find the runs to look at

Triage the run the developer names. When they name none, take the newest nightly run. The
Greenhouse Supervisor bot starts the nightly each night with `gh workflow run`, so a nightly run
is a run of `nightly.yml` on master whose event is `workflow_dispatch` (or `schedule`, from before
2026-12-02). `gh run list` takes one `--event` at most, so list without it and keep those two:

```
gh run list --repo BloomBooks/BloomDesktop --workflow nightly.yml --branch master --limit 10 --json databaseId,createdAt,conclusion,headSha,attempt,event
```

A developer's own run of the workflow on master counts too. When it left a suite unticked, that
suite's tests are missing from its results, so they neither fail nor pass there (step 7).

If it passed and no BloomE2E test passed only on a retry (below), say so, close or comment on cards
as step 7 says, and stop.

**A test that passed only on a retry is a failure for this triage.** The nightly runs BloomE2E with
`--retries=1`: a test that fails runs once more in a fresh Bloom, and the run goes red only when it
fails both times. A test that failed and then passed on its retry leaves the run green, but it
failed without a code change to explain it, so it is flaky, and the no-flaky-tests rule in the root
`AGENTS.md` applies. Record it on a Nightly Failure card exactly as a failure (steps 3 and 4). The
nightly's Slack report says "needed a retry" in its headline and lists each such test with its
shard under "Passed only on a retry:". Each line ends with what each try did, such as "failed,
then passed". Every line is a failure to record, and the try to read is the one that did not do
what it expected (a "failed as marked" try expected to fail). A line can also read "passed, then
failed": the test was in a serial group that Playwright retried because another of its tests
failed, and this test broke on the group's retry. That is a failure on the retry, not a pass. Without the report, read each
shard's `e2e-retried-shard-<n>.txt` in its `e2e-junit-shard-<n>` artifact, which lists them, one line
per test; the shard's Playwright json report, `e2e-results-shard-<n>.json`, is beside it.

## 2. For each failed run, name what failed

```
gh run view <id> --repo BloomBooks/BloomDesktop --json jobs        # failed jobs and steps
gh run view <id> --repo BloomBooks/BloomDesktop --log-failed       # the failing step's log
```

The log is large, so filter it:
- The run's summary lines (`* ✅` / `* ❌`) give each suite's counts.
- Drop `[WebServer]` lines, which are noise from the component tests.
- Playwright failures start at `  1) <spec>:<line> › <title>`. The 40 lines after that give
  the error and the source line.
- C# failures show as `Failed <TestName>`.

Ignore errors from passing suites, such as `AggregateError` stacks in the vitest output.

Account for every job and every step that `--json jobs` shows as failed, not only the failed
tests: a step that runs no test, such as a step of the report job, fails the nightly too. Each
such failure gets a card like a failed test (steps 3 and 4), whose `**Test:**` line names the job
and the step, or the summary (step 5) says in one line why it needs none.

## 3. Find each failure's card

Every card has a `**Test:**` line naming each test it covers, as the spec file (or C# class) and
the test's title. The line is usually in the description but can be in a comment, so read both;
when a card has more than one `**Test:**` line, the newest one is the one that counts. Search the
tagged cards, closed ones included, for the test's title, then for its spec file or class:

```
/issues?query=tag:%20%7BNightly%20Failure%7D%20%22<words from the test title>%22&fields=idReadable,summary,description,comments(text,created),customFields(name,value(name))
```

A failure that is not tied to one test (a whole suite crashed, a step's teardown failed) has a
card whose `**Test:**` line names the suite, or the job and step; search for that.

When the tagged search finds nothing, search all BL cards for the test's title and for its
`[Test Case ID n]`, because a developer may have filed the failure as an ordinary bug. When an
untagged card clearly covers the failure, use it instead of making a new card: tag it Nightly
Failure (POST `{"id":"104-289"}` to `/issues/<id>/tags`), add the `**Test:**` line to its
description after the attribution line if it has none, and go on with it as below.
Without the tag, the card stays out of the Greenhouse's fix order.

When the card that covers the failure was resolved as a duplicate of another card (a
"duplicates" link, read with `links(direction,linkType(name),issues(idReadable,resolved))`, or a
comment saying so), the failure counts against the card that it duplicates. When that card is
unresolved, tag it Nightly Failure and add the `**Test:**` line if it has none, as for an untagged
card above, and comment there rather than on the duplicate. When that card is resolved too, go on
with it as with any closed card below. Either way, the summary (step 5) names both cards, such as
"BL-17215 (BL-17564 was closed as its duplicate)".

Then decide which of these it is. When the card is Closed, or its fix has merged and it is in Ready
For Testing, Waiting for build or Waiting for publish, it is one of the last three:

- **Seen again:** a card covers this test and it failed the same way. Comment on the card.
- **Same test, new symptom:** a card covers this test but it failed in a different way. Comment
  on the card with the new symptom. Make a new card only if the cause is clearly different.
- **The fix did not hold:** the nightly ran with the card's merged fix. Comment that the test failed
  again after the fix, and move the card back to Ready For Work (below). When step 7 closed the card,
  no fix was made: say instead that it failed again after the nightlies that closed it passed.
- **The nightly did not have the fix:** its commit is older than the card's merged fix, so the failure
  says nothing about the fix. Comment that, and leave the card's State as it is. A comment on a Closed
  card makes YouTrack move it to Incoming, so set such a card back to **Closed** afterwards.
- **New:** no card covers it. Make one (step 4).

**Whether a nightly had the fix:** it did when the merge commit of every merged pull request of this
repository that the card links as its fix (`gh pr view <url> --json mergeCommit`) is in the commit
that the nightly ran: `git merge-base --is-ancestor <merge commit> <headSha>` exits 0, after a `git fetch`.

**Moving a card back to Ready For Work:** comment first, because a comment on a Closed card moves it
to Incoming. When the card has no Kanban Board, set one as for a new card (step 4), because YouTrack
refuses Ready For Work without it. Then set the State and clear the Assignee with one POST to
`/issues/<id>`. A card that is assigned to someone, such as its tester, counts as theirs, so nobody
else would take it up; the comment names the person whom this takes off the card.

```
{"customFields":[
  {"name":"State","$type":"StateIssueCustomField","value":{"name":"Ready For Work"}},
  {"name":"Assignee","$type":"SingleUserIssueCustomField","value":null}]}
```

One cause can break several tests at once; give them one card and list each test on its
`**Test:**` line.

**A card that fails the nightly is no longer one to live with or close.** A card can have been set
aside: its Bot Recommendation is "Live with for now" or "Close", or its Kanban Board is
"Issues We'll Live With for now". When you comment on, tag or reopen such a card because its
failure failed the nightly (step 2), take that away, because a person sorting the board with the
Card Sorter reads those fields and could park or close a card that is breaking the nightly. Clear
Bot Recommendation, and when the card is on "Issues We'll Live With for now", move it to the
current sprint of the Bloom Kanban board, read as for a new card (step 4). One POST to
`/issues/<id>` does both; leave out the Kanban Board entry when the card is on another board:

```
{"customFields":[
  {"name":"Bot Recommendation","$type":"SingleEnumIssueCustomField","value":null},
  {"name":"Kanban Board","$type":"SingleVersionIssueCustomField","value":{"name":"<current sprint>"}}]}
```

Then add a sentence to the card's comment, such as: "It had been accepted as one to live with,
but it now fails the nightly, so this triage cleared its Bot Recommendation and moved it to
<current sprint>." For a "Close" card, write "It had been recommended for closing" instead, and
name the move only when you made one. A test that is marked to fail (`test.fail()`) and passed
instead does not count here: leave that card's fields as they are.

A first look means about one level down, no deeper. Usually that is the error and the trace,
plus the screenshot or the Bloom log from the run's artifacts (`e2e-report-shard-<n>`,
`component-tester-traces`, `bloom-diagnostics`, `e2e-bloom-logs-shard-<n>`). The e2e suite runs
in shards (the e2e job's matrix in `nightly.yml` sets how many), each a job of its own
("BloomE2E shard 1" and so on), so a failed e2e test's report and logs are in the artifacts of
the shard that ran it. `bloom-diagnostics` is uploaded
on every run that reached the visual-regression suite, green ones included. It holds Bloom's own
logs (`Log*.txt` from `%TEMP%\SIL\Bloom`, one per Bloom the visual-regression suite launched),
the Windows application event log, and the hung-Bloom watchdog's samples. Each shard's
`e2e-bloom-logs-shard-<n>` holds the logs of every Bloom that shard launched, one
`<temp folder name>-<pid>_Log.txt` per Bloom. Neither holds anything from the C# tests: they
point `TEMP` at a folder of their own, which the nightly does not upload.

A failed e2e test's own Bloom log is `test-results/<test folder>/bloom-log.txt` in
`e2e-report-shard-<n>` (`bloom-log-1.txt`, `bloom-log-2.txt` and so on when the test restarted
Bloom), beside the `collection/` copy, the screenshot and the trace; read that one.
`e2e-report-shard-<n>` is uploaded both when a shard fails and when one of its tests passed only on
a retry. The first try's evidence is in `test-results/<test folder>/`, and the retry's in
`test-results/<test folder>-retry1/`. For a test that passed on its retry, the first try's folder
is the one that shows the failure.

The tests of an installed Bloom (`src/BloomE2E/tests/*.installed.ts`) run in the job
"installed-bloom / Installed Bloom tests", which installs published alphas instead of testing the
run's build. A failed one's report, trace and screenshot are in `installed-bloom-report`, and the
logs of every Bloom it ran, with the installer's and Velopack's, in `installed-bloom-logs`. Such a
Bloom logs in `%TEMP%\SIL\BloomAlpha` as `Log.txt`, not with a log of its own per launch. Since
these tests test a published alpha, a failure can be in that alpha, or in the update feed, as well
as in the test: say which alpha the test installed and which it updated to.

```
gh run download <id> --repo BloomBooks/BloomDesktop -n <artifact> -D <scratchpad folder>
```

A failed e2e test's folder in `e2e-report-shard-<n>` holds `api-timeline.txt`: the calls that
Bloom's UI made to its API, in the order they started, with each request's body. When the order of
those calls is what says whether the test or Bloom is wrong, read that first; for a trace without
one, `node src/BloomE2E/scripts/apiTimeline.mjs <the test's folder>` prints the same. For the rest
of a Playwright trace, unzip `trace.zip` and read its `test.trace` (test steps) and `0-trace.trace`
(console). Once a sentence or two describes the failure, stop
there. Delete the downloaded artifacts when you are done; they have deep paths, so on Windows use
`rm -rf` from Git Bash.

## 4. Write it on the card

**A comment on an existing card** says which nightly failed, as a link to the run, and how:

```
Failed again in the 2026-11-14 nightly ([run 43210987654](https://github.com/BloomBooks/BloomDesktop/actions/runs/43210987654)), the same way as before.
```

Add a sentence when the symptom is new, or when the first look found something that the card does
not say yet. Don't repeat what the card already says. For a test that needed a retry, say what its
tries did instead of only "failed", for example "Failed in the 2026-11-14 nightly (run …) and passed
on its retry", or "Passed in the 2026-11-14 nightly (run …), then failed when its serial group was
retried".

**A new card:**
- Summary: `Nightly: ` and then what fails, in a few plain words (`Nightly: the Leveled Reader
  comes back on level 1 instead of the level the book was left on`).
- Type **Bug**, State **Incoming**, Reporter Name **Nightly Test Failure**, and Kanban Board the
  current sprint of the **Bloom Kanban** board, read from `/agiles?fields=name,currentSprint(name)`.
  Set them with a POST to the issue's `customFields`; Kanban Board is a
  `SingleVersionIssueCustomField`, and Reporter Name is a `SimpleIssueCustomField` whose value is
  the plain string. A command (`/commands`) can't
  set Kanban Board.
- The tag **Nightly Failure**: POST `{"id":"104-289"}` to `/issues/<id>/tags`. Don't tag through a
  command: `tag {Nightly Failure}` makes a new private tag named with the braces.
- Description, after the attribution line:

  ```
  **Test:** `reader-tool-stage-and-level.spec.ts` › "each book remembers its own level [Test Case ID 442]"

  **Failed:** 2026-11-11 ([run 43013004427](https://github.com/BloomBooks/BloomDesktop/actions/runs/43013004427))

  <the assertion that failed, and what the first look shows, labelled as a first look>

  <what is not yet known>
  ```

Keep both brief. Do not paste stack traces or log dumps. Short identifiers (a test name, an
endpoint, a commit) are fine.

Also look at any open PR that a card links, and say on the card when its state has changed
(merged, closed).

## 5. Write a brief summary for the team

A triage that found something ends with a very short summary, which goes in the thread of the
nightly's own report in Slack's #bloom-team-developers, so the team sees that the night was
looked at. When a Greenhouse Worker runs this skill, the Greenhouse posts the summary there. When a developer
runs it, put the summary in your report so the developer can post it. If the run passed and no test
needed a retry, write no summary: the nightly's own report already says it passed.

Keep it to a few lines: `[Claude triage]` on a line of its own, then which run was covered, then
one line per failure saying whether it is new, seen again, failed again after its fix, or failed in a
run that did not have its fix yet, with a short name and its card. A test that needed a retry gets a
line like a failure, which says what its tries did ("passed on its retry", or "failed on its group's
retry"). When step 7 leaves cards to the
testers, one last line names them. For example:

```
[Claude triage]
Last night's run failed in one e2e test, new: the Leveled Reader came back on level 1 instead of 2. [BL-17099](https://issues.bloomlibrary.org/youtrack/issue/BL-17099)
```

No stack traces, no log excerpts. The repo is public, but the post goes to people, so keep it
plain.

## 6. Report

Tell the developer what each run showed, and which cards you commented on, moved back to Ready
For Work, made or closed. That high-level picture is the deliverable. For each new or unexplained
failure, say plainly that its cause is still open. Whether and when to investigate it further is a separate decision, and
it is the developer's.

Never present waiting to see whether a failure recurs as an option. A test that failed without a
code change to explain it is already flaky, and the no-flaky-tests rule in the root `AGENTS.md`
applies from its first failure.

## 7. Close a card whose test has passed since

A card tagged Nightly Failure that is not resolved is closed when its test passed in every
nightly after the last one that failed it or could not show a pass, and there is at
least one such nightly, unless someone is at work on the card: it is In Progress, or a pull
request that it links is open. When its `**Test:**` line (the newest one, in its description or a
comment, as step 3 says) names several tests, every one of them
must have passed in each of those nightlies. A nightly that cannot show a pass is no failure, so it
does not reopen anything; it only means that the count of passing nightlies starts after it. Every
earlier failure is already a comment on the card.

A nightly passed a test only when all of these hold:

- Its results name the test itself as passed. The results are uploaded on every run and kept 14
  days: `e2e-junit-shard-<n>` for each BloomE2E shard, `installed-bloom-junit` for the tests of an
  installed Bloom, and `nightly-test-results` for the C#,
  vitest, visual-regression, component and guide (`connect-my-ai`) tests (`TestResults.xml` and the `*-junit.xml` files).
  The HTML report is uploaded only when a shard fails or a test passed only on its retry, so it is
  not where a pass is read. A test that was skipped, left out of the run, or missing from its
  results did not pass, and a run that succeeded does not count on its own. A nightly whose results
  have expired cannot show a pass.
- The test passed on its first try. The junit files write a BloomE2E test that passed only on its
  retry as a plain pass, so read the shard's `e2e-retried-shard-<n>.txt` as step 1 says: a test that
  passed only on a retry failed that night.
- The job that ran it finished on its own: in `gh run view <id> --json jobs`, its conclusion is
  `success` or `failure`, not `cancelled` or `timed_out`, and its log does not show Playwright's
  global time limit. A shard that was cut off still uploads pass entries for the tests that
  finished, so the results file alone cannot show this.
- That job was not rerun. GitHub keeps one run id across attempts, so a green rerun can hide a red
  first attempt. Compare the job with the same job in `gh run view <id> --attempt 1 --json jobs`:
  when its id is the same, it ran once, and the run counts however many times other jobs, such as
  the report job, were rerun.
- The test is not marked to fail (`test.fail()`) or to be skipped in the commit that the nightly
  ran (its `headSha`). An expected failure shows no failure in the results, so it looks like a
  pass there.

Add a comment that names the run that failed and each later run in which the test passed, then
set the card's State to **Closed**. When the test fails again, step 3 moves the card back to Ready
For Work.

Do not close a card whose fix has merged while its State is **Ready For Testing** or **Waiting for
build**, even when its test has passed in every nightly that this step asks for: the testers close
it. Add the same comment, but end it by saying that this triage would close the card because its test
has passed, and leaves it open in case someone planned to test it. Skip the comment when the card
already has one like it from after its test last failed. The summary (step 5) names the cards left to
the testers, all in one line. A card in Waiting for publish is already resolved, so this step does
nothing with it.

## Limits

- Make or reopen cards only for nightly failures, as above. Don't make branches or fixes without
  asking.
- Close a card only as step 7 says. Any other card closes through the usual review and testing of
  its fix.
- Don't dispatch a CI run.
- Commit and push only as the developer directs.
- Never treat "it passed on a rerun" as an outcome. Passing in the nightlies after a
  failure closes a card only as step 7 says, and never recommend waiting for a failure to recur.
  The no-flaky-tests rule in the root `AGENTS.md` applies.
