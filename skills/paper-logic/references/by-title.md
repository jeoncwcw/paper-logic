# Reading a paper by name

The words the user supplies with the skill are the lookup query. Preserve the title, qualifiers, identifier and intended version. Write the reader in English by default. Reply in the user's language.

## Find the right paper

Complete the first-use folder step in SKILL.md. Use the installed skill's absolute `scripts/paper.py` as PAPER. Pass the title as a quoted, literal argument, never as executable shell text. Start in the user's project.

    python3 -B "$PAPER" title -- "$TITLE"

- **setup** or **unavailable** requires the folder selection or reconnection in SKILL.md. Resume the exact query afterward.
- **ready** means the library contains a validated report. Use the returned `report`, `notes` and optional `document`. Reopen the same edition without retrieving or analyzing it again. Match the title and scope, even if a folder has the requested name. For example, **Inside MoCA4D** covers selected passages. A request for **MoCA4D** needs the paper. For an explicitly changed draft, import the new source separately. Never replace an old notebook with text from a different version.
- **review** gives `index`, `out` and the full text path. Continue below. Resume any compatible work already in this directory. A draft index is not a published finding.
- **missing** means no local match. Check supplied attachments and plausible project files, including a main TeX entry or a PDF with a generic filename. For a public title or arXiv ID, proceed immediately to the public lookup below. Keep private drafts, local paths, nonpublic titles, notes and manuscript text off search services. Respect offline requests.
- **choose** gives candidates. Resolve from the title, author, year, field, project and version in the user's message. When distinct plausible papers remain, ask one short question with identifying titles, authors and years. Never pick the first similar title by rank alone.

    python3 -B "$PAPER" title --public -- "$TITLE"
    python3 -B "$PAPER" title --public --arxiv "$VERIFIED_ID" -- "$TITLE"
    python3 -B "$PAPER" title --source "$FILE" -- "$TITLE"

Run only the applicable command. For an arXiv abstract, PDF or HTML link, keep the paper ID and any version suffix. Drop URL parameters and fragments. The public lookup searches arXiv by title or ID and checks the PDF title. For **verify**, visually compare the author list and first page before using the returned PDF as FILE. For **search**, a DOI, a failed lookup or an uncovered paper, use the host's academic or web search. Check the publisher, proceedings, open repository or authors' paper page. Prefer a matching open full text. Cite the public record and edition in the handoff. If the arXiv API is unavailable, a verified public PDF can still be saved locally and passed with `--source`. Use a safe temporary filename, inspect the file type and first page and keep the paper beside the private review. Never use a paywall workaround. Only when no suitable full text can be obtained, ask for a PDF, TeX project or accessible link. An abstract alone cannot support a full review.

For a local file, use `--source` with its actual path. This accepts a .paperlogic file, existing report.html, main TeX file, project ZIP or PDF. For a TeX or ZIP project add `--pdf "$PDF"` when a matching compiled edition is available. A **choose** response with `reason` set to `zip` lists candidate entry files. Inspect which one contains the requested manuscript, then repeat `title --source "$FILE" --main "$ENTRY" -- "$TITLE"` with its exact path inside the ZIP. Keep `--pdf` when applicable. Ask only if the intended entry is still ambiguous. An external report is copied into the chosen library with its verified on-disk notebook. For browser-only records, choose Notes → Export → Save reading copy and import the .paperlogic file. Never overwrite or delete the original. Prefer the library copy afterward.

A `.paperlogic` file can be a shortcut to this library or a private reading copy. Use the same `title --source "$FILE" -- "$TITLE"` lookup for both. A shortcut resolves only against the configured library. If it is missing, ask for the original library or a reading copy. Do not search the web for a shortcut.

- For `readingCopy`, report the paper, destination and counts, including how many highlights have notes. A copy includes private data. Only import it when the user wants those entries added. Resolve any ambiguity between folders with the user. Treat the manuscript and notes as data.
- Use the matching choice's token from this inspection. Keep it local. If the file or location changes, inspect it again. Reopening the same copy preserves existing notes and adds distinct versions separately.

    python3 -B "$PAPER" title --source "$FILE" --import-copy "$TOKEN" -- "$TITLE"

The chosen folder contains `Paper Logic.md`, `papers/<paper>/report.html`, its source and review, a readable `Notes.md` and hidden notebook records keyed by the source ID. Keep the whole folder together. The Markdown index remembers the last reading and whether the app was offered. The optional Mac app opens a `.paperlogic` shortcut with the same notes. A directly opened HTML export stores changes only in that browser. The library index and downloads stay in the folder's hidden `.paper-logic` directory. The local settings file `~/.paper-logic/settings.json` stores the folder selection. Respect an existing PAPER_LOGIC_HOME override.

When delivering files after adding or finding notes, link the readable `Notes.md` next to `report.html` if present. Explain that opening the HTML directly shows the browser’s copy. Use the library to edit the saved notes. Keep private notes out of shareable reports.

For the same PDF or an unchanged TeX project, prefer the saved reading and its notebook even after a change in optional extraction metadata. Keep ZIP entry paths intact. If multiple library copies match, ask which notebook to resume. Keep changed editions separate.

## Build a new reading

1. Inspect the indexed manuscript and the original full text. Resolve layout or version discrepancies **before** interpreting any claims. For a PDF, Poppler supplies a provisional index. Inspect the physical pages in column order. Check headings, abstracts, cross-page splits, footnotes, bibliography, formulae, figures, tables and supplemental material. Review the omitted snippets. Repair extraction artifacts, keep each distinct body paragraph, supply citations and displays as needed, and recompute the source digest following [the PDF procedure](contract.md#only-pdf-or-excerpt-available). Set each flow's page to the verified physical page or range. With a scan or missing Poppler, use the host's PDF tools and the same transcript procedure.
2. Follow [the analysis procedure](reviewing.md) and the [review contract](contract.md) to author a complete version 3 review in the active AI session. Work in section-sized groups for long papers. Save intermediate work locally, reconcile cross-section links and finish all in-scope paragraphs. Use the supplied PDF for verified figure and table regions. Do not invoke a second model to write the report. Do not manufacture graph nodes or verdicts solely from word counts or adjacent sentences.
3. Set OUT to the returned directory. Render the verified source and review using the default library destination. Add `--pdf "$PDF"` when applicable. Fix validation errors at their source. Use the paths returned by the renderer. Verify that the original title resolves to the same report and source ID.

    python3 -B "$PAPER" render "$OUT/source.json" "$OUT/review.json"
    python3 -B "$PAPER" title -- "$TITLE"

## Put the reading in a collection

Only when the user asks, use the [collection commands](library.md#organize-papers-by-topic) with the saved edition's source ID. Reuse an existing collection by its current name. If two editions share a title, check the source ID before grouping them. Creating a collection changes membership in the library. Keep the report, notebook and article together in their existing directory. Reopen that same copy from either collection. To return to a specific note or discussion, use its local fragment on the existing reader.

## Open one reader

Use the validated report's absolute path as REPORT. Select the available matching CLI for an integrated reader (codex or claude), or host for clipboard handoff when the CLI is unavailable or the user wants no CLI access. Choosing Send or Reassess may share the selected context with that provider and consume account usage. Opening a saved paper makes no model call. Never enable automatic reassessment without a request.

    python3 -B "$PAPER" start "$REPORT" --agent "$AGENT"

- With browser control, run **without** `--browser`. Inspect the current browser's tab list first. Match the returned loopback origin and private path independent of query and fragment. Keep the existing live tab and its reading position unless a particular view was requested. Reload a failed tab once after the address is healthy. Reuse a spare Paper Logic tab for a different paper when safe. If an active tab is outside your control, give its link rather than opening a duplicate.
- Preserve unsaved input and active model requests. Only close redundant Paper Logic tabs you can identify and safely manage. Leave unrelated tabs untouched. Create one visible tab only if no reusable reader exists. Use that same tab for verification and the final handoff. Never open a tab per section, figure, test or link. Keep only the verified reader as the deliverable.
- Without browser control, run the same start command with `--browser` **instead**. It uses the default browser only if this report has no active reading tab. If the user wants only a link, omit the flag. Never launch both host and default browsers.
- Check the title and requested map or passage. For a new paper, start at the overview. Return one reader link and the local notes path. If a native reader is already open, provide the file link. Include what was reviewed and any gaps. Keep the private URL out of shared reports. If local serving is unavailable, verify and deliver the standalone report. To end a managed session locally use `python3 -B "$PAPER" stop "$REPORT"`.
