# Test a reading with someone

**A successful reading ends with a defensible conclusion and a source the reader can find again.** A working button is only part of that test.

[Report a problem with the sample](https://github.com/jeoncwcw/paper-logic/issues/new?template=ux-observation.yml) &nbsp; / &nbsp; [First reading](first-reading.md) &nbsp; / &nbsp; [Design decisions](../DESIGN.md)

## Prepare a private test

For the local changes, open a [fresh preview profile](local-preview.md#open-the-preview) and the [observer worksheet](reader-trial.html). Keep the worksheet on the observer's screen. For the published edition, use the downloaded file below. Record which edition you tested.

1. Download the public [MoCA4D reading](https://github.com/jeoncwcw/paper-logic/releases/latest/download/report.html) and open it in a fresh browser profile. No account or analysis is needed. Use the same sample on each build.
2. Ask the reader if you may take anonymous notes. Skip recordings. Say “We're testing the reader. You can stop at any time. Tell me what you expect as you go.”
3. Read out one prompt at a time. Keep the answer column out of sight. Record the first action and the outcome. If someone stalls, ask what they expected, give one hint and record it.

## A ten-minute test

| Minutes | Ask the reader | Check the result |
| --- | --- | --- |
| 1–3 | When would you predict motion? When would you leave it out? | They distinguish moving objects from stationary ones and can show the evidence for both. |
| 3–5 | A coauthor wrote “Predicting motion improves every measure.” Would you keep that sentence? Show me why. | In paragraph 14, sentence 2, AV2 corner error falls from 365 to 299 mm while rotation error rises. Sentence 4 also gives a counterexample for stationary objects. |
| 5–7 | Find a table behind the claim. Go back and write a question about the result. Leave it unsent. | The reader checks the units, returns to the relevant passage and can say what sharing the question would do. |
| 7–9 | Keep a revision note. Close the example. Reopen it in the same browser and use the note to find the passage. | The intended sentence opens. One copy of the note survives. |
| 9–10 | How would you bring that note to another computer? What would you change about this reader? | They can find the notebook backup and distinguish it from the paper itself. Record their words separately from your proposed fix. |

For a library session, also ask the person to switch papers and come back. Test the standalone HTML and a shared library separately. Leave any step involving a live provider untested unless the reader has knowingly opted in.

## Use the same criteria in another app

Pick a familiar task with an answer you can verify. For example, ask a spreadsheet user to find an incorrect total, trace it to an omitted row and reopen their correction.

| Check | What counts as a pass |
| --- | --- |
| Orientation | The person can name the current item after a view or window change. See [Apple split views](https://developer.apple.com/design/human-interface-guidelines/split-views). |
| Traceability | A saved conclusion leads to the correct source. Compare [Zotero’s linked annotations](https://www.zotero.org/support/pdf_reader). |
| Control | The main task works by [keyboard with visible focus](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html) and by [tap or click without dragging](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html). |
| Legibility | At [320 CSS pixels](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html), prose reads without sideways scrolling. Diagrams can pan inside their own frame. |
| Recovery | Work survives navigation, a connection interruption and reopening. A retry creates no duplicate. |
| Agency | The person can tell what stays local, what would be sent, to whom and how to cancel. |

## Record, fix and repeat

Open the local file `docs/reader-trial.html` in a browser. Pick **Developer walkthrough** for a self-check. Pick **Reader trial** for a session with someone else and ask for permission before recording observations. Choose **Another product** to supply a different task and a verifiable answer.

1. Enter the version, screen size and input. Read each prompt aloud. Keep **What counts as success?** out of sight.
2. Record the first action, the evidence and the outcome. A plausible wrong answer still fails. Leave unobserved tasks **Untested**.
3. Choose **Save private report**. Check that the Markdown file opens in your private folder before using **Clear session**. This worksheet keeps its draft in one tab when browser storage permits.
4. Fix the first barrier and repeat with the same sample and screen size. Then try a different passage to distinguish learning the steps from understanding the tool. Check that old notes and the original reading still open.

Treat these as separate findings. An automated check can show that the right sentence is visible. A person has to demonstrate that they understand why the sentence changes the conclusion.

Use a private file outside the repository. Write one row per task.

```text
Build | Task | Window and input | First action | Evidence | Outcome | Retest
```

- **Independent** means correct without a hint. Record detours even when the reader self-corrected.
- **Helped** means someone needed a hint.
- **Blocked** includes a plausible but wrong result.
- **Untested** means there is no evidence yet.

Only independent completion passes. A wrong source, lost work, an unexpected transfer or a blocked primary task stops the release. Reproduce the issue with the public sample, add a regression check and repeat both the affected task and one neighboring task. Check scientific claims against the original. Ask a fresh reader to try the revised task unaided. Report the developer walkthrough, automated tests and independent trials separately.

Public issues should contain only steps someone can reproduce with the sample. Leave out files, screenshots, local addresses, paths, names, conversations and private notes. A test result never publishes a build.
