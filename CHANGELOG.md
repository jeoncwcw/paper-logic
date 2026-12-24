# What changed in Paper Logic

## [0.4.1](https://github.com/jeoncwcw/paper-logic/releases/tag/v0.4.1)

Keep the paper in view while you check an answer.

- **Ask beside the paper.** On a wide screen, drag the Mini window to a clear spot. Choose **Dock** to read the same conversation below the paper. The reader remembers your choice for each paper.
- **See what the paper says.** Open **Sources** to compare quoted words with the AI’s interpretation. If a quote does not match, the card shows the source passage for you to check.
- **Follow the evidence.** Select a card to highlight the passage in the paper. Step through the sources with the arrows, then choose **Back to text** to return to your place.

[Try it in the reader](GUIDE.md#directly-in-the-reader) &nbsp; / &nbsp; [Update an existing installation](GUIDE.md#update-an-existing-skill) &nbsp; / &nbsp; [Compare with 0.4.0](https://github.com/jeoncwcw/paper-logic/compare/v0.4.0...v0.4.1)

## [0.4.0](https://github.com/jeoncwcw/paper-logic/releases/tag/v0.4.0)

Paper Logic 0.4.0 pairs your original PDF with a clickable argument map. Follow a claim to the passage that supports it, then switch to the reflowed text for a closer read.

- **Read while the map builds.** See saved progress, open Settings or return home to browse other papers. Choose how much to analyze on your first run. Add detailed paragraphs later and request author review when you need it.
- **Inspect uncertain citations.** A mismatch between a proposed citation and its sentence leaves the connection open for review. Compare the source passages in Evidence while analysis continues. Reuse completed stages after an interruption.
- **Follow the evidence.** A new layout puts the main point above a paragraph’s connections. Claims show the method, results and limits when the paper supplies them. Figures scale to the reading pane.
- **Keep your place.** Zoom the original PDF, mark text in eight colors and find the same anchored notes from the Mac app, browser library or skill. Choose the Paper Logic name to go home or the back arrow to return to your results.
- **Recover a deleted paper.** Move a saved reading to Trash, undo the change or restore it later. The original file, annotations and saved analysis stay on disk.

[Choose how much to analyze](GUIDE.md#choose-how-much-to-analyze) &nbsp; / &nbsp; [Update an existing installation](GUIDE.md#update-an-existing-skill) &nbsp; / &nbsp; [Compare with 0.3.1](https://github.com/jeoncwcw/paper-logic/compare/v0.3.1...v0.4.0)

## [0.3.1](https://github.com/jeoncwcw/paper-logic/releases/tag/v0.3.1)

- **Find on arXiv** opens the search form even when the library search field is empty. Enter a title, title keywords, an arXiv ID or a link to its abstract, PDF or HTML page.
- **Add paper** now offers both **Choose file** and **Search arXiv** in the Mac app and browser library. Compare titles, authors, years and versions before downloading a PDF. Reopen an existing edition with its notes.
- Local searches stay on your computer. You can turn public lookup off in **Settings**. Searching and checking the paper use no AI requests.
- On Mac, the standard browser test run uses Chrome to avoid a WebKit test window that could cover the desktop. Playwright WebKit tests remain available on a dedicated display.

[How to add a paper](GUIDE.md#add-a-paper) &nbsp; / &nbsp; [Update an existing installation](GUIDE.md#update-an-existing-skill) &nbsp; / &nbsp; [Compare with 0.3.0](https://github.com/jeoncwcw/paper-logic/compare/v0.3.0...v0.3.1)

## [0.3.0](https://github.com/jeoncwcw/paper-logic/releases/tag/v0.3.0)

The Mac app, browser library and skills can follow the same highlighted words, table values and saved conversations. You can move from reading a result to checking its evidence without losing your place.

| Task | In 0.2.0 | In 0.3.0 |
| --- | --- | --- |
| [Organize papers](GUIDE.md#organize-your-library) | Choose one local folder and reopen papers by title. | Put a paper in several collections. Find an annotation by color or text, or include saved conversations in your search. Return to the filtered list with **Library**. |
| [Mark a passage](docs/first-reading.md#find-a-highlight-again) | Save notes and questions against a source. | Highlight exact words in four colors. Pin, edit or move a note beside the passage. Repeated words in one sentence keep their own locations. |
| [Check an argument](GUIDE.md#read-the-full-graph) | Read an overview, claims, paragraph diagrams and 2D or 3D maps. | Inspect the evidence and limits around a selected claim, follow the same branch in 3D and return to the cited words. A review can take you to the passages you need to compare. |
| [Verify a number](docs/reading-workspace.md#take-a-number-back-to-the-sentence) | Open figures, tables and links to the paper. | In an indexed table, select a value, see its row and column, ask or take a note about it and trace it to the result or caveat. Compare with the original image when available. |
| [Ask while reading](GUIDE.md#discuss-the-reasoning) | Discuss a passage, compare sources, select a Codex model and save replies. | Resize the discussion. Keep drafts separate by provider. Preview the conversation up to a chosen reply and continue in Codex or copy it into another chat. |
| [Change readers](GUIDE.md#keep-reading-across-chats) | Open saved readings from the shared folder. | Send your position from the Mac app to a browser tab. Changes to saved marks, comments and answers appear across readers on the same library. Export a private reading copy to move a standalone reading. |
| [Analyze a manuscript](docs/reading-workspace.md#when-you-have-your-own-paper) | Add PDF, TeX and Overleaf projects and run analysis in stages. | Check extracted text, select a main TeX file, see incomplete sources and resume compatible stages. A different provider or model starts a separate analysis. |

### Updating from 0.2.0

Use the [new starter](https://github.com/jeoncwcw/paper-logic/releases/download/v0.3.0/paper-logic-starter.zip) and [follow the update guide](GUIDE.md#update-an-existing-skill). The installer can preserve the old skills and a locally built Mac app. The app and its PDF helper build for the architecture of the Mac. This release distributes source for local builds.

Open your original library to keep your saved work. An old standalone HTML file still contains its original viewer. Its unsent drafts stay in that browser. [Transfer saved entries](docs/first-reading.md#move-your-notes-into-the-library) before changing devices. An older analysis may lack cell links or other source detail.

### Try it offline

[Open a practice library](docs/reading-workspace.md) with two examples and saved replies. The [test guide](docs/local-preview.md) and [observer worksheet](docs/ux-evaluation.md) cover both reading and revising without using an AI plan or changing your main library.

[Compare the source](https://github.com/jeoncwcw/paper-logic/compare/v0.2.0...v0.3.0) &nbsp; / &nbsp; [Previous release](https://github.com/jeoncwcw/paper-logic/releases/tag/v0.2.0)
