# The Paper Logic reader

[Your first reading](docs/first-reading.md) &nbsp; / &nbsp; [Get started](README.md#get-started) &nbsp; / &nbsp; [Try MoCA4D](#try-the-example) &nbsp; / &nbsp; [Your library](#keep-reading-across-chats)

The left pane holds the paper. The right pane shows the argument, paragraph structure, evidence checks and your notes. **Overview** gives you a first reading. **Precise map** lets you audit the reasoning. Start with the browser, the skill or the Mac app. All three can share one local library.

[Try a practice library](docs/reading-workspace.md) with two saved papers and an offline reply. Already using Paper Logic? [See what changed](CHANGELOG.md) and [update your installation](#update-an-existing-skill).

## Choose how to run it

For a first look, double-click **examples → moca4d → report.html**. For practice with collections and saved answers, use the [offline preview](docs/local-preview.md#open-the-preview).

To work with your own papers, [download the starter](https://github.com/jeoncwcw/paper-logic/releases/latest/download/paper-logic-starter.zip), unzip it and open a terminal in the folder containing `reader.py`. On a Mac, type `cd` and a space, drag the folder into Terminal and press Return. Use Python 3.9 or later. The browser library and skill require no Python packages.

| Goal | Run from the source folder |
| --- | --- |
| Read in a browser without installing anything | `python3 reader.py` |
| Install both personal skills and choose whether to add the Mac app | `python3 tools/install.py` |
| Install both skills and build the Mac app together | `python3 tools/install.py --with-app` |
| Install just the Codex skill | `python3 tools/install.py --host codex --skill-only` |
| Install just the Claude Code skill | `python3 tools/install.py --host claude --skill-only` |
| Build just the Mac app | `python3 tools/build_mac.py --install` |

A personal skill lives in `~/.agents/skills/paper-logic` for Codex and `~/.claude/skills/paper-logic` for Claude Code. Restart the host or begin a fresh chat. On a Mac, the interactive installer offers the app once. Declining or using `--skill-only` saves your choice. You can still use `--with-app` later. Unattended installs only build the app with that flag. Existing copies are kept. A host that only copies a skill directory cannot run the project installer. Use the combined command above for both.

### Update an existing skill

The ordinary installer keeps existing copies. To replace them, download and unzip the new starter. Finish any active analysis. Save an unfinished question as a note or copy the text. Quit Paper Logic with **⌘Q** before updating the Mac app. In the new folder, use the command that matches your setup.

| Update | Command |
| --- | --- |
| Codex and Claude Code skills | `python3 tools/install.py --skill-only --update` |
| Both skills and your locally built Mac app | `python3 tools/install.py --with-app --update` |
| Locally built Mac app only | `python3 tools/build_mac.py --install --update` |

For just one skill, add `--host codex` or `--host claude` to the first command. Reopen your host or start a fresh chat. For the browser, stop the old server with Ctrl+C and run `python3 reader.py` in the new folder.

Keep the printed backup paths. They contain your previous installations, including local edits. To restore one, close the app or finish the skill task. Move the new copy aside. Put that backup’s `previous` folder back at its original location and rename it `paper-logic` for a skill or `Paper Logic.app` for the app. Leave the library and `~/.paper-logic` in place.

An older tab can keep its own draft if the new reader opens at a different address. Open the same paper from the same library to find your saved notes and conversations.

### Browser library

Keep the terminal open. The first time, under **Choose a library folder**, select **Use this folder** or **Choose another folder…**. Use a private folder you can keep. Your library contains saved readings, collections, notes and discussions.

In an empty library, **Open sample** opens **Inside MoCA4D** without signing in. Later, look for it in **Library**.

### Add a paper

In the Mac app or browser library, choose **Add paper**.

**Find a paper online**

1. Under **Find on arXiv**, enter a title, words from the title, an arXiv ID such as `1706.03762` or an arXiv link. Choose **Search arXiv**.
2. Check the title, authors, year and version. Choose **Download PDF** on the row you want. For a copy already in the library, use **Open saved paper** or **Check text**.
3. If the title needs confirmation, use **View PDF** to check the first page and authors before **Use this PDF**. Open **Check extracted text** before starting analysis.

You can also click **Find on arXiv** beside the library search field. An empty field opens the search form. A title in the field starts a search when you click the button. If the paper is missing, try its arXiv ID or select a PDF you already have.

**Open a file on your computer**

Select **Choose file**. You can also drop files into the browser library.

| What you have | What to choose |
| --- | --- |
| A paper you downloaded | The PDF. Check that you can select the words on its pages. |
| A single LaTeX file | The `.tex` file. If it includes other files, choose the whole project ZIP. |
| An Overleaf project | The ZIP. Choose the main file you compile. Use **Change main file** if you picked the supplement by mistake. |
| Source and a compiled PDF | On Mac, name them alike, such as `study.zip` and `study.pdf`. In the browser select both at once, up to 100 MiB combined. In the Mac app keep them side by side and select the source. |
| A saved reading | A saved `report.html`, private `.paperlogic` copy, or `.paperlogic` shortcut. A shortcut needs the original library. |

Before sending a new paper, open **Check extracted text**. The preview lists every indexed paragraph by section. Find a result you know and check the words, numbers and equations around it. If something is missing, use **Choose another file** to add the full project. **Analyze available text** covers just the excerpt. Paper Logic labels incomplete sources in the reader.

For a LaTeX draft, check the methods and appendix in particular. The reader respects a literal `\includeonly` list and skips disabled `\iffalse` branches. It leaves out both sides of recognized conditions that depend on a template switch. If you need the content from one of those branches, use the compiled PDF. Check the preview for private material before you analyze a draft with custom commands.

The library runs on `127.0.0.1`. Keep the private address to yourself. Choose **Paper Logic** for Home or use the back arrow to return to your list. A second invocation prints the active URL. Use `python3 reader.py --no-open` when an AI host controls the tab. Press Ctrl+C to end the library. Managed paper sessions close after 12 hours of inactivity.

The source launcher can build a small, temporary PDFKit helper on a Mac with Command Line Tools. Other systems need Poppler's `pdftotext` for PDF indexing and `pdftoppm` to display the original pages. PDF text extraction can miss columns, equations and tables. Check the source pages before relying on the analysis.

### Choose how much to analyze

The Mac app and local browser library ask the first time you analyze a paper. Choose **Start with the map** for an overview or **Continue through every paragraph** for a close read. Both start with the argument map. Change your default in **Settings → Analysis**. Your provider may count each extra stage toward your usage limits.

| What you want | What to do |
| --- | --- |
| Read while the map builds | Read the paper on the left. The right side shows the current stage and saved work. In a narrow window choose **Progress**. |
| Read another paper | Choose **Paper Logic** in the top left. Open a saved reading. Choose **View progress** to come back. Keep the app or local server running. |
| Inspect one paragraph | Select it in the paper. You can see its mapped connections. With a connected provider, request a closer reading for this paragraph. |
| Analyze the rest later | Open **Library**, find the paper and open its details. Choose **Analyze all paragraphs**. |
| Check a draft | Select **Include author review** before starting. Review explains weaknesses and suggests a direction for your revision. |
| Pick up after a failure | Choose **Open saved map** to read the work that passed validation. Select a saved analysis if you see several. If the map itself is missing or invalid, check the error before you retry. |

**When a reading stops early**, select the paper from Home. A green panel shows how much work was saved locally. **Open saved map** uses no AI requests. It checks the saved stages in order and stops at the first missing or damaged stage. The working copy and your original file stay on disk. To continue, choose the same provider and model. **Resume analysis** can reuse compatible stages.

![Open the saved map even when both providers are signed out.](docs/recover-map.png)

**Settings → Analysis** checks individual claims against the manuscript by default. To add phrase explanations, extra sentence links, reading order or transition explanations, open **Optional explanations**. These four options start off. They affect new analysis. Changing a setting does not rewrite saved readings.

**When a citation needs review.** Open **Evidence**, or **Review → Evidence** for an author review. When a suggested citation cannot be matched to the selected sentence, the connection stays visible as **Open**. Check the marked sentence and any nearby sources before relying on it. This warning describes a mismatch in the analysis. The paper’s reference may still be correct. Paper Logic can continue with the other paragraphs. Missing source anchors, unreadable input and provider failures can still interrupt a run.

### Switch between the original PDF and Paper Logic

For a saved reading with a matching local PDF, use the switch above the paper. **PDF** keeps the printed pages. Zoom in to inspect a figure or select a sentence to see its connections. **Paper Logic** wraps the text as you move the divider. A matched passage keeps its place and highlights in either view.

If the switch is missing, open the reading from your library with the original file available. Standalone HTML works without the PDF. Word matching depends on selectable text. If an equation, scan or unusual column does not match, check the printed page and use **Paper Logic** to mark the indexed text.

### Build the Mac app

Use a Mac with macOS 13 or later, Apple silicon or Intel. Install [Apple Command Line Tools](https://developer.apple.com/documentation/xcode/installing-the-command-line-tools) with `xcode-select --install` if needed. Finish the Apple installer, then run the command above. No Apple Developer Program membership is needed to build on your own Mac.

The installer compiles the reader and PDF helper from this source tree, uses the Python interpreter supplied by the developer tools and verifies the local signature. It writes **~/Applications/Paper Logic.app**. It leaves Gatekeeper enabled and makes no system-wide changes. Keep the developer tools installed. The Mac app opens saved papers from Finder through `.paperlogic` shortcuts. Use **⌘L** for the library, **⌘O** for a file and **⌘N** for a note. **⌘R** reconnects a saved reading after a long sleep without starting a new analysis.

To replace an existing local build, [follow the update steps](#update-an-existing-skill). The installer checks the copy in `~/Applications` before replacing it. If it cannot identify an older app, it stops. Inspect that copy before deciding whether to move it yourself.

**Did you see “App Update Required” about macOS 28?** On an Apple silicon Mac, choose the app in Finder and press **⌘I**. The local build targets your chip. Its **Kind** should say **Apple silicon**. Older **Universal** builds can also run natively. In **System Settings → General → About**, check **Intel-based Apps** if that option appears. Update any listed component from its developer. If a warning appears only when asking a question, check the installed CLI and its runtime too. [Apple explains the change to Rosetta](https://support.apple.com/en-us/102527).

### Providers and privacy

- The skill analyzes a paper in the active AI chat. Change that model in your host. A saved reading needs no new model request.
- The app and browser library use your installed [Codex CLI](https://developers.openai.com/codex/auth/) or [Claude Code](https://code.claude.com/docs/en/setup). Sign in with your own eligible account through the official CLI. In **Settings**, select a provider and choose **Check again**. Paper Logic stores no provider secrets. Usage, availability and processing depend on the provider and plan. See [Claude Code terms](https://code.claude.com/docs/en/legal-and-compliance).
- The app and browser library check the CLI account before sending each analysis stage, question or paragraph for reassessment. If they cannot confirm a plan login, your question stays in the reader. Choose **Current AI chat** to copy it. When you run the terminal reader with an explicit provider, it follows your own CLI settings. [Codex environment overrides](https://developers.openai.com/codex/noninteractive/) and [Claude Code authentication settings](https://code.claude.com/docs/en/authentication) can affect billing.
- For Codex, choose a model in **Settings** or before **Analyze paper**. The list comes from the installed CLI. **Codex default** works when the CLI has no catalog. An unavailable explicit choice must be changed. The question bar also lets you switch models for a reading. Explicit Codex model IDs are saved with replies.
- **Analyze paper** sends indexed text, equations and relevant analysis context to the selected provider. A LaTeX manuscript can include extracted captions and rows from simple tables. Check the extraction first. Long papers use several stages. When the paper is too long for a single overview, the confirmation screen shows how many complete paragraphs the map will use. The detailed readings still cover the full index. Each stage can retry once if validation fails. Reloading the local library reconnects to the same job while its server is running.
- **Cancel** stops local work. It cannot recall text already sent. To reuse completed stages, reopen the same paper with the same provider and model. The app shows how many stages it found and checks them before reuse. Selecting a different model starts a separate analysis. Your earlier progress stays on disk.
- Return in the library search field looks for saved papers. Submitting an arXiv search sends your query to arXiv. Selecting a new result downloads a PDF into the library’s `.paper-logic/downloads` folder. Neither step uses your AI plan. For a private draft use **Add paper → Choose file**. To turn off online lookup in the app and browser library, uncheck **Settings → Allow searches on arXiv**. For a skill, ask it to work locally.
- The browser checks new PDF, TeX and ZIP files in a temporary local folder. Starting analysis saves a copy in the library's hidden `.paper-logic/imports` directory, including any matching PDF. That copy can remain after cancellation. Keep the entire library private, including hidden folders.
- Add the same PDF or the same TeX project again to return to your saved reading. For a ZIP, keep the entry file and internal paths unchanged. Changes to indexed sources, including the bibliography, start a separate edition. The earlier reading keeps its notes.
- Directly opening a standalone HTML reading uses local browser storage. Choose **Notes → Export → Save reading copy**, then **Add paper → Choose file** in Library to move your annotations with the paper.

To manage the Codex CLI choice without the app, list the available model IDs, select one or restore the CLI default. The preference is stored in `~/.paper-logic/codex-model.json` for a standard installation.

```sh
PAPER=skills/paper-logic/scripts/paper.py
python3 -B "$PAPER" models
python3 -B "$PAPER" models --set MODEL_ID
python3 -B "$PAPER" models --default
```

## Organize your library

1. Use **Details** beside a paper. Under **Collections** choose **New collection**, type a topic and choose **Create**. Check a second topic to include this paper in both. If you only see a list of topics, choose **Edit** first.
2. Select a topic in the sidebar to see its papers. On a small screen, open the menu above the list. Choose **Manage papers** and tick each paper you want. Each change saves as you go. Choose **Done** at the top to see the finished list. Uncheck a paper to remove it from this topic. The paper and notes stay in **All papers**.
3. Open **Details** again and choose **Read passage** under your latest note or highlight. **View note** opens the saved entry. The back arrow beside **Paper Logic** takes you back to the list in the same window. In the Mac app you can also press **⌘ L**.
4. For an older note, choose **With notes**. Enter a few words from a highlight or comment. Choose **Read passage** for text or **Open source** for a figure or table. **View note** shows your comment. A result marked **¶14, sentence 4** points to the fourth sentence of paragraph 14. If you started with a title search, choose **Search saved notes** to reuse those words.
5. Remember a question but forgot the title? Check **Include saved conversations** and enter words from your question or the answer. Choose **Open conversation** to see the exchange. **Read passage** or **Open source** takes you to its evidence. Clear the checkbox to search just notes and highlights. Before you save your first note, a title search offers **Search saved conversations** directly.

These searches stay in the selected library, even with arXiv enabled. Unsent drafts are excluded. Returning to paper search clears your private query.

**Continue reading** marks the last paper you opened. If two papers share a title, look for their original filenames. When both filenames match, use the folder names to choose a notebook. Copies of the same edition share collection membership. Each folder keeps its own notes and conversations.

To find highlights without knowing the paper title, open **With notes** and choose **All highlights** or a color. Choose a collection to narrow the list. Leave the search box empty to see every matching passage or enter words from the quote or comment. Choose **Read passage** to go there. The back arrow beside **Paper Logic** restores your results. To search conversations again, choose **All notes** and check **Include saved conversations**.

You can search **With notes** for a number with its unit, such as `14.480°/s`, or the original TeX, such as `\circ`. Inside a paper, use the search box in **Notes** for rendered formulas. For complex expressions, try a short piece of TeX or a nearby word.

You can also ask your skill to *“Find my saved note about moving pairs, even if I forgot the title.”* To search directly in a terminal, run `python3 -B "$PAPER" library --find-note "moving pairs"`.

See the [illustrated walkthrough](docs/reading-workspace.md#put-the-same-paper-in-two-collections).

### Restore a deleted paper

1. In **Library**, open the paper’s details and choose **Delete paper…**. You can also choose **Manage papers** in **All papers**.
2. Check the title and choose **Move to Trash**. Select **Undo** if you picked the wrong paper.
3. Later, open **Library → Trash**. Choose **Restore** and then **Show in library**. Your saved reading, notes and highlights are still there.

![The confirmation names the paper, explains how to get it back and starts with Cancel selected.](docs/delete-paper.png)

Trash hides that reading from the library and its searches. It keeps the files on disk, including your original manuscript. A separately exported copy or an already open tab can still show the paper. If you only want to take a paper out of one collection, edit its collection membership.

## Read a paper by title

Once installed, type the skill name and the title in your existing AI chat.

| Host | Example |
| --- | --- |
| Codex | `$paper-logic MoCA4D` |
| Claude Code | `/paper-logic MoCA4D` |

The skill checks saved readings and local manuscripts first. For a new public paper it looks for an exact title on [arXiv](https://info.arxiv.org/help/api/user-manual.html) or verifies an accessible copy through the host's search. A short name or an arXiv ID also works. Add an author or year when several papers share a name. For an unpublished paper, use a local file or say “local only”.

On first use, choose a library folder. The app and both skills use the location in `~/.paper-logic/settings.json`. The library keeps its index in `.paper-logic/library.json`, downloaded preprints in `.paper-logic/downloads/` and the readings in `papers/`. Keep all of these directories together when you move a library. Repeating a request in a different project reopens the same edition. An unavailable folder prompts you to reconnect or choose another one.

**Paper Logic.md** at the top of your folder links the last reading and each paper's notes and conversations. Its links stay relative when you move the folder. Write your own reading goals under **Personal notes**. Paper Logic refreshes the index above that section. If you already have a file with that name, the `library` command shows the alternate file under `memory`. Opening a paper link directly gives you an offline copy. Use the app, browser library or skill for the shared notebook.

In a new chat, ask the skill to “resume my last paper.” It matches the saved edition before opening it. The folder remembers that you answered the app prompt even after a move. A new computer still needs you to select the folder once.

To set a location explicitly, replace the example path with a folder of your own. Use a private folder outside any public repository.

```sh
PAPER=skills/paper-logic/scripts/paper.py
python3 -B "$PAPER" library --set "$HOME/Documents/Paper Logic"
python3 -B "$PAPER" library --list
python3 -B "$PAPER" title -- "MoCA4D"
```

The `title` command only resolves the source. The host session writes the analysis. A plain `render` publishes a complete reading and its notebook in the selected folder. Use `-o` for an explicit separate export. Developers can isolate a session with the `PAPER_LOGIC_HOME` environment variable. Unset it to return to the selected library.

## Try the example

Open [the MoCA4D sample](examples/moca4d/report.html) in your browser or choose **Open sample** in the library. *Inside MoCA4D* is a guided excerpt from [Changwoo Jeon and Jongyoo Kim's paper](https://arxiv.org/abs/2611.34370). It has its own edition and notebook. Ask for `MoCA4D` or `2611.34370` to work with the full paper.

1. Start in **Overview**. Follow the two causes of image motion. Select **Test** to see how the authors isolate object motion and **Limit** to find the stationary-pair result.
2. In **Claims**, compare the contribution of Star Optimization with the claim about motion accuracy. The abstract compares Star to Kalman filtering of the same observations. The camera-only control changes the predicted object transform inside Star.
3. In **Precise map**, select the main claim. Each connection has a direction and a reason. Select an arrow to inspect the inference or a sentence number to read the source. **Browse** searches nodes, links and paragraphs. **Needs attention** isolates uncertain links.
4. Select paragraph 14. **Main point** explains where predicted motion helps. Select sentence 2 to see why more accurate corners can coexist with worse rotation. Compare sentence 4 for the stationary case.

![The five sentences of the MoCA4D one-step experiment around their central finding.](docs/paragraph.png)

5. Press **/** and enter `298.62`. Follow the Table S3 result, choose **Show image** to check the original, then choose **Read data → Read result**. The same measurement is rounded to 299 mm in the sentence.
6. Open **Review** to compare the percentages in the abstract with the means printed in Table S6. The difference in the last decimal warrants a check against unrounded measurements.
7. Ask a question below the paper or click a margin mark and choose **Ask**. This selects the original words and leaves your private comment out. A selection can span sentences. **Compare** adds a separate passage. If you have an unfinished question, choose **Keep original** or **Use new passage**. Choose **Save as note** under a reply to keep an editable copy with its references. **View conversation** returns to the discussion.

In 3D, drag or use the arrow keys to rotate. Scroll, pinch or use the plus and minus keys to zoom. **Rotate** starts a slow turn. **Reset view** or the Home key restores the opening view. Position and brightness distinguish reading levels and carry no measure of evidential strength.

To see a result in context, select it in **Precise map** and choose **3D**. If a single question leads to that source, you’ll see the corresponding step. For a passage shared by several questions, read from the centre outwards. **Supported by** leads to evidence. **Limited by** leads to a condition that narrows the claim. Use the arrows beside the count to see more connections. Choose **Inspect connection** to compare the sentences at both ends. Returning to **3D** restores that branch.

**Expand map** fills the reader area. Where labels would collide, focus or tap a star to reveal its name. Close the explanation or press **Esc** to clear the selection. Reviews with secondary findings offer **Show all**. On small screens this also expands the map. **Show less** restores the split view. Use **All questions** or **Full map** to move back one level.

Follow arrows from the source to the point it informs. A dashed amber line flags an issue or qualification. A dotted line points to context such as a definition or an experimental condition. Choose **Close** or press **Esc** to dismiss a relationship explanation. Source links use manuscript-wide sentence IDs. The center shows the paragraph and the local sentence number.

When many passages lead to one point, use **All links** to filter by relationship and the arrows to page through connections. You can also jump to a connection by name. A smaller set stays visible so the labels fit. Use the sentence reference on a card to read the text in context.

### Read the full graph

**Branches** places the main claim between the work and the evidence. For example, the one-step control holds the previous box and the camera estimate fixed. Select a link from the stationary pairs to see why this result limits the claim. Use **Ask about link** to discuss the inference with both passages.

![The full graph places the central claim between the contributions, tests and limitations.](docs/argument-branches.png)

- A node count opens the statements folded into that branch. **All nodes** unfolds every branch. **Other links** includes the connections that cross between branches. Select a title for its focused diagram.
- Drag the map or its miniature to move. Use the selector beside the miniature to jump to a named node. The arrow keys move between nodes when a title has focus. Follow the relationship below the selector to move one step toward the main claim. Select **Branches** or **Fold all** to return.
- In the manuscript, select a linked sentence to locate its nodes without leaving the graph. The selector lists the roles of a shared sentence. The margin number opens the paragraph analysis. On phones, **Show manuscript** restores the split view.

Use `#map` for the overview, `#precise` to inspect a claim, `#network` for the full graph or `#galaxy` for 3D. The MoCA4D sample accepts `#network/motion3d/s9` for the main claim, `#paragraph/p14/s44` for the AV2 trade-off, `#table/S3` for the one-step results and `#motion` for the illustration. Navigate within your local copy. These addresses select saved passages and make no model requests.

Select a paragraph in the paper or choose **Paragraph** (**Read** on a phone). Start at the center of **Paragraph flow**. Each branch names a sentence’s role and the idea it contributes. Select a sentence or its line to highlight the source and read how it connects to the central point. A single key sentence sits at the center. When several sentences carry the point, a short synthesis sits there and the key numbers link to the originals. Background paragraphs use **Context**. Open **In reading order** to check the transitions around the selected sentence.

**Connections in the paper** shows the selected sentence’s direct references first. Select the relationship to read why it matters, the title to follow a node or the source to read the exact sentence. Use the paragraph number above the analysis to return to the summary and the sentence number to return to the selected explanation. **Follow text** keeps the analysis aligned as you scroll. **J** and **K** move through paragraphs.

Press **/** to find text, a paragraph (`p5`), a sentence (`s12`) or a numbered equation (`Eq. 2`). You can also try a table number or the wording of a review comment. **Esc** returns to the prior view. The divider adjusts the reading area. On narrow screens the manuscript sits above the map. Review scope, source coverage and instructions are in the information menu.

A separate fictional study used in the tests includes the [LaTeX project](examples/manuscript/main.tex), [review data](examples/demo/review.json), [Markdown report](examples/demo/report.md) and [Mermaid graph](examples/demo/diagram.mmd).

## Review a paper

Select the claim or sentence you want to check, then open **Review**. Each category starts with the items that cite that passage. If there is no match, choose another item or close Review to keep reading. **Evidence** shows the verdict before the claim. A check mark only records that you read the item.

Choose **Add note** on a review item to keep the selected passage, the critique and your own response together. Expand the Paper Logic heading to reread the reasoning. In **Notes**, **View review** returns to the same item and sentence. A saved copy of the critique remains available if a later analysis changes it.

With the starter project open in either host, ask the agent to use [SKILL.md](skills/paper-logic/SKILL.md) and [the review contract](skills/paper-logic/references/contract.md). For example,

> Use skills/paper-logic/SKILL.md to review examples/manuscript/main.tex. Work from the manuscript without reading the completed example. Start with the thesis and a short reading path from the problem to the limits of the evidence. Map contributions, measurements, assumptions and gaps. Give each paragraph a main point, a description of what the other sentences add and directions to related passages. Save an English report in private/trial and leave the manuscript unchanged.

For an actual paper, replace the path with your main TeX file or an Overleaf project ZIP. Supply a matching compiled PDF for tables, equation numbers and page references. To review only part of a long draft, identify the sections and ask for the dependencies needed to check those claims.

### Make the skill available by name

From the starter directory choose one installation scope. Use `--personal` for all your local projects or give a project path. Both commands accept `codex`, `claude` or `both` and preserve existing installations.

```sh
python3 tools/install.py --personal --host both
# For a single project instead
python3 tools/install.py /path/to/manuscript --host both
```

| Host | Project directory | Example in a new session |
|---|---|---|
| [Codex](https://developers.openai.com/codex/skills/) | `.agents/skills/paper-logic/` | `$paper-logic Review main.tex and make a claim map with paragraph analysis.` |
| [Claude Code](https://code.claude.com/docs/en/skills) | `.claude/skills/paper-logic/` | `/paper-logic Review main.tex against paper.pdf and trace the central claims to their evidence.` |

An alternative is to extract [the skill ZIP](https://github.com/jeoncwcw/paper-logic/releases/latest/download/paper-logic.zip) into either host's project skills directory. The archive contains the `paper-logic/` folder with its scripts, templates, license and instructions. If an earlier copy exists, compare it with the new version before replacing any local edits.

### Start or reopen a saved reader

Run `python3 -B skills/paper-logic/scripts/paper.py start examples/moca4d/report.html --browser`. Add `--agent codex` or `--agent claude` for an installed CLI. Omit `--browser` when your host controls a tab. The command reports the verified private address and whether a tab is active. The launcher reuses a matching reader and avoids opening a duplicate while a tab is active. The server runs on loopback, exits after 12 idle hours and creates no login item. To end it sooner use `python3 -B skills/paper-logic/scripts/paper.py stop examples/moca4d/report.html`.

## Discuss the reasoning

Choose **Preview** beside the question box to check which passages and earlier messages the prompt includes. Expand **Full prompt** to see the exact text. Preview works locally. It leaves your clipboard alone and makes no AI request. To leave earlier questions and answers out, clear **Include the last exchange**. This choice applies to upcoming questions about this paper in this reader. **Copy again** keeps the original selection of earlier replies, even if another window added an answer in the meantime.

### In your current Codex or Claude session

Open the saved HTML file. Type below the paper or select text and click **Ask about this**. To discuss a paragraph summary, use the conversation icon beside it. **In the manuscript** previews relevant source sentences. Select **Compare** to pair the selection with another passage. Click **Copy question** and paste the prompt into your AI chat. Paste the JSON reply into Paper Logic and choose **Add reply**. Each excerpt links to a sentence, section and paragraph. **Context** reopens the selection and sources. Follow-up questions retain recent turns.

To pause a question, ask about another passage or continue a saved conversation. Choose **Save and switch**. Come back through **Notes → Conversations → Resume question** or **Resume reply**. Paper Logic restores your sources, comparison, draft and any reply you started pasting. It restores the original provider and model when available. **Copy again** copies the question without clearing the reply. Drafts stay in this browser and stay out of backups and library search.

To test the round trip without a model, open [the fictional practice study](examples/demo/report.html#ask/s12), choose **Compare** and select the first sentence in Methods (s6). Enter “Does the design justify a causal claim?” and choose **Copy question**. Paste the contents of [the sample reply](examples/demo/reply.json) into the reply field. Select its second quotation to locate the exact passage, including both group sizes. This sample belongs to the fictional study.

The skill can also obtain the same context directly in your host session. A sentence ID, such as `s13`, identifies an original sentence. `summary:p5` identifies the generated summary for paragraph 5. The [contract](skills/paper-logic/references/contract.md) lists additional keys.

```sh
PAPER=skills/paper-logic/scripts/paper.py
python3 "$PAPER" context examples/demo/report.html --target step:causal:1:1 --compare s6
python3 "$PAPER" context examples/demo/source.json examples/demo/review.json --target step:causal:1:1 --compare s6
```

### Directly in the reader

Select a passage and choose **Ask**. On a wide screen, the answer opens in a small window at the bottom right. Drag the title bar to move it. Double-click the title bar to put it back. **Dock** places the same conversation below the paper. Choose **Mini** to move it back. The reader remembers your choice for this paper and temporarily docks the conversation if space is tight.

Choose **Sources** under a reply to compare the original passages. The words in quotation marks come from the paper. The text below **AI interpretation** explains how it relates to the answer. Swipe across the cards or use the arrows. Select a card or a paragraph link to see the passage in context. Once you select a card, the arrows also move the paper to the next passage. **Back to text** returns to your reading position.

Drag the top edge of the discussion to adjust its height. With the top edge focused, Left and Right move the mini window to either corner. You can also focus the separator, use the arrow keys, or press Enter to expand and restore. Use **Shift Enter** for a new line. Choose the passage above an earlier question to ask about it again. If you have an unsent draft, **Keep original** leaves it attached to its current source. **Use new passage** carries the wording over to the earlier passage and its original comparison.

Each provider can have its own draft. Switch back to the same provider in the same reader to continue typing. If you change the library's provider in **Settings**, reopen the paper for that choice to take effect. Previously saved answers stay in **Notes** under **Conversations**.

Use the optional loopback server with a signed-in [Codex CLI](https://developers.openai.com/codex/noninteractive/) or [Claude Code CLI](https://code.claude.com/docs/en/cli-reference). From the starter folder, run one of the following commands and open the printed address. Choose the CLI in the question bar below the manuscript. Add `--browser` to open the address automatically. Use **Current AI chat** to switch to manual copying. The URL gives access to this local session and should stay private.

```sh
PAPER=skills/paper-logic/scripts/paper.py
python3 "$PAPER" open examples/demo/report.html --agent codex
python3 "$PAPER" open examples/demo/report.html --agent claude
```

The `open` command needs only the installed skill and an exported Paper Logic HTML file. It reads the saved data, validates the review, restores the embedded exhibits and uses the installed reader code. Reopening the same report restores its local notebook. Use **Notes → Conversations** to choose a thread. To build directly from the two JSON files, use `python3 "$PAPER" serve examples/demo/source.json examples/demo/review.json --agent codex`. Add the same `--pdf` or `--graphic` options you used to render the figures.

| Reader action | What the CLI receives |
|---|---|
| Select or scroll through text, inspect figures or explore the map | Nothing by default. The saved review opens immediately. |
| **Send** | Your question, selected text, an optional second sentence, up to ten passages with equations and citation or exhibit titles, up to eight argument links, relevant analysis and up to four previous exchanges with this provider. Choosing a citation or group adds up to eight short bibliography entries. Asking about a table or a value includes the available caption and transcribed rows. Separate notes and images stay local. |
| **Reassess** | One paragraph and its equations, a neighboring sentence on each side, the title, section, claims and contributions. The analysis updates for the local session. |
| **Copy question** | No direct request. The prompt goes to the clipboard for you to send. |

Each live CLI request uses the selected provider's account and data policies. Usage limits or charges may apply. The reader stores no API credentials. It rejects unknown sentence IDs and displays the full source sentence if a quoted phrase does not match. Verify a reply against its evidence. The reader saves conversations and review marks locally, separately from the TeX and exported reader.

To request reassessment whenever you select a new paragraph, explicitly add `--review-on-click`. The toolbar lets you pause it. A successful refresh is cached for that local server session. Ctrl+C stops the server.

### Continue in the Codex app

Choose **Continue in Codex** beside the answer you want to resume. Expand the answer count to check the conversation and cited passages. Only replies through that answer are included. Later replies, separate notes and unsent questions stay out.

- **Open in Codex** opens a draft when the discussion is in this library and the personal Codex skill supports saved conversations. The draft contains the skill name and local identifiers. Review it before sending. The skill on this computer looks up at most twelve answers at a time. If the skill is project-only, missing or older, copy the conversation or [update the personal skill](#update-an-existing-skill).
- **Copy conversation** includes the text and source passages. Use this if you're reading a standalone file, don't have the skill or want to continue in a different app. Paste it and review it before sending.
- To revisit an existing chat, use **Copy chat deep link** in Codex. Under **Link an existing Codex chat**, paste the local chat link and choose **Link chat**. **Open linked chat** reopens it. Copy any new replies yourself. The link stays in the current browser or app. **Manage linked chat** lets you unlink it.

For a separate desktop window, [pop out the chat in Codex](https://learn.chatgpt.com/docs/reference/settings#keep-a-chat-near-your-work) and choose **Always on top**. Place it beside the paper. The reader’s **Mini** window stays inside Paper Logic.

The [offline preview](docs/local-preview.md) lets you inspect and copy a sample conversation. It keeps Codex closed.

## Keep reading across chats

The local reader saves **Notes**, **Conversations** and review marks in `.paper-logic/<source_id>/` beside the report. Run it with a CLI as above or choose manual handoff to the current chat.

```sh
PAPER=skills/paper-logic/scripts/paper.py
python3 "$PAPER" open examples/demo/report.html --agent host
```

Select text and choose a highlight color or **Note**. To add a comment to an existing highlight, open its marker in the margin and choose **Add note**. To move a comment, choose **Move** and click the new sentence or choose it from the sentence list. To keep the comment without its color, choose **Remove highlight**. Save with **⌘ Enter** or **Ctrl Enter**. For a highlight longer than 600 characters, **Ask about first sentence** uses the opening sentence. Select a shorter phrase to ask about those exact words. Your comment stays private.

To mark several passages, click **Highlight** in the paper toolbar. In a narrow window, look for the highlighter just before Figures or Search. Choose a color and drag across each passage. On a touch screen, select the words first and tap a color. With a keyboard, select the text and press **Enter**. The ring shows your current color. **Undo** reverses up to 20 changes in this session. If a note has changed elsewhere, the reader keeps the newer version. Choose **Done** or press **Escape** to return to normal selection.

**Try it in Inside MoCA4D.** Search for “On AV2, corner error”. The first error falls. The second rises. Select just the word “error” after “rotation” and choose a color. Open its margin marker. **Match 2 of 2** identifies which value you marked. Choose **Ask** and then **Preview** to check the surrounding words. Notes and Markdown keep that distinction when the reader can verify the exact match. If the match remains unclear, select the full phrase “rotation error”.

Once **Notes** contains two entries, you can filter by color and sort by **Paper order**. A highlight with a comment appears under both **Written notes** and its color. **Export** keeps the full notebook even with a filter active. If the notebook could only load some entries, **Save partial JSON** is for recovering those entries. Retry and wait for **Saved locally** before making a complete reading copy.

In **Notes**, **This paragraph** filters entries by source, comparison or cited passages. Pin a note, search your records, follow a quotation or choose **Continue conversation**. Starting a new question thread leaves old threads available. Confirmed deletion removes the chosen record from this notebook.

In another Codex or Claude chat, ask Paper Logic to resume the same report and read the relevant local records. For example, “Continue my notes on examples/demo/report.html. Check what the study design lets us infer in S12.” The skill uses the same source index and can retrieve a small set of entries.

```sh
python3 "$PAPER" notes examples/demo/report.html --recent 5 --json
python3 "$PAPER" notes examples/demo/report.html --color green --json
python3 "$PAPER" library --color green
python3 "$PAPER" notes examples/demo/report.html --sentence s12 --json
python3 "$PAPER" notes examples/demo/report.html --find "prior knowledge"
python3 "$PAPER" notes examples/demo/report.html --sentence s12 --title "Scope" --add "Check group selection in S6."
```

A note has an `id` and each saved exchange has a `thread` ID. Use `#notes/ID` or `#conversations/THREAD_ID` at the end of the private reader address to revisit one. `--sentence s12` matches entries anchored to S12, compared with S12 or citing S12. `--thread THREAD_ID --json` retrieves the turns in order. A question draft and its selection are kept in the current browser until sent or cleared.

On a Mac, choose **File → Open in Browser…** inside a reading. Your default browser opens at the same paragraph, claim, saved note or highlighted words. A selected table value and its linked passage travel together. If the same paper is open in a browser, choose **Send to open tab**. Return to the tab within two minutes. Choose **Open here** to follow the position, or dismiss it to keep reading. In the motion example this also carries the camera and car settings, playback position and selected object. The app, browser library and skill share saved highlights, notes, colors and answers for the same paper in the same folder. Allow a moment after a change or return to a background window. If the reader says **Sync paused**, keep it open and choose **Retry**. Unsent drafts stay with the reader where you wrote them. No cloud account or network drive is required.

In the skill, try *“Highlight the words ‘caused better retention.’ in blue in sentence S12 of the retrieval example. Add a note to check the control group.”* To see the result later, ask *“Show my highlights in that paper.”* You can also use the [notebook commands](skills/paper-logic/references/library.md#resume-an-existing-paper).

The canonical notebook is `notebook.json`. A library reading also has a visible `Notes.md` export with relative links. Edit entries in the reader. Existing unrelated Markdown files are left alone. Moving the report requires keeping its hidden notebook directory. Keep these records, the private address and exports out of public repositories. A different source digest starts a separate notebook. Recheck locations when a manuscript changes.

Opening the standalone HTML directly stores records and drafts in the current browser when available. [Back up the notebook and import it](docs/first-reading.md#move-your-notes-into-the-library) to move saved records between browsers or onto disk. Drafts remain browser-local. A **Markdown** download is a readable copy. Check the save status at the foot of Notes before closing if the server stopped.

To copy library notes to a standalone reading, choose **Notes → Export → JSON backup** in the library, then **Notes → Import** in the HTML file. If you only have the paper folder, you can select its `.paper-logic/<source ID>/notebook.json` file directly. The import adds saved entries to this browser. Later edits stay in each copy until you transfer them again.

If the local reader restarts at its saved private address, the open tab renews its connection before retrying an expired local authorization. A failed provider login still requires a valid sign-in. Ambiguous network failures leave the question available for manual retry. Automatic replay is limited to an authorization failure that occurs before a provider is invoked.

## Equations in text and notes

Click a linked equation or section to read it in place. **Back** returns to the reference. If two displays belong to one sentence, the address keeps the specific one you chose. When no printed number is available, the reader shows the source label in words.

Drag over an equation and choose **Copy TeX** to keep its symbols, subscripts and superscripts. You can include words on either side. A thin track under a long expression indicates more content. Scroll inside the formula or focus it and use the horizontal arrow keys. On a Full graph node, press Shift with an arrow to scroll the formula. The arrow keys alone move between nodes. A note or a question keeps the underlying TeX when you select the expression.

## Figures, tables and citations

Use a matching local PDF and verified crop regions, or supply individual LaTeX graphics by label. The skill records the correct page, number, caption and source sentences in the [review data](skills/paper-logic/references/contract.md). PNG and JPEG files work directly. PDF rendering needs Poppler's `pdftoppm`. Example options for a paper with a figure labeled `fig:design` follow.

```sh
python3 "$PAPER" render private/review/source.json private/review/review.json --pdf paper.pdf -o private/review
python3 "$PAPER" render private/review/source.json private/review/review.json --graphic fig:design=figures/design.png -o private/review
```

Figures appear in the text. On a phone, a figure above the abstract opens from its caption line. Use the **Figures** gallery beside Search or a numbered reference to inspect the artwork and tables. Use the arrow keys to browse or choose **Read in context** to return to the relevant passage. Select a citation number to see the cited title, where the manuscript uses it and any checks linked to that specific work.

**Read data** opens a checked transcription when one is available. Select a value to ask about it or add a linked note. Use the arrow keys between values and Space to select or clear one. **Read result** goes to the sentence about that measurement. **Read in context** goes to the general discussion when no specific result is linked. [Try a value in Table S3](docs/reading-workspace.md#take-a-number-back-to-the-sentence).

For LaTeX, open a table reference to read its caption and any simple rectangular grid. If the compiled page is also available, choose **Read TeX table** to inspect its cells and **Show image** to check the page. Row and column numbers count from the first cell, including any headers. Check units against the printed labels. The reader uses the source label when it cannot confirm a printed number. A caption alone gives no access to the contents of a chart or a complex table. Open the compiled PDF to check them.

The Mac PDF reader can match numbered captions to sentences. A marker beside the caption shows which figure or table you opened, even when several share one page. Click a value to magnify it. Use **Fit width** to compare columns, **Fit page** to see the whole page and **Go to caption** to return. When the PDF title differs or a caption is ambiguous, check **Figures** for a notice. Always compare important values against the original PDF.

To follow a prior study, press **/** and enter a title or a number in brackets. In **Inside MoCA4D**, try `[19]`. The first result opens the WildDet3D citation. The next two take you to the sentences that cite it. Click the group of numbers in the first sentence and expand **[19]** to see both uses together. **Ask about [19]** selects that work. **Ask about these citations** selects the group. You still decide whether to send or copy the question.

When you select a citation, only the selected bibliography entries accompany the passages. The passages keep their original wording and citation numbers. The saved conversation keeps a short copy of the chosen entries under **Selected bibliography**. You can see it again in History or when continuing in Codex. Check the cited paper's methods and results before relying on the claim.

## Rebuild the fictional practice study offline

Python 3.9 or later with the standard library is sufficient. The following commands package the distribution, index the sample ZIP and render the included review.

```sh
python3 tools/package.py
PAPER=skills/paper-logic/scripts/paper.py
python3 "$PAPER" extract dist/overleaf-example.zip -o private/trial/source.json
python3 "$PAPER" render private/trial/source.json examples/demo/review.json --metadata examples/demo/crossref.json -o private/trial
```

Open `private/trial/report.html`. The offline reader opens in 2D by default. Add `--start-in-3d` to the render command to open directly on the star map. For a new paper, the host AI must write a corresponding `review.json` between extraction and rendering. After edits, extract the source again and revisit affected claims. The renderer rejects a mismatched source ID.

### Existing services

| Service | How to use it |
|---|---|
| [Overleaf](https://docs.overleaf.com/managing-projects-and-files/downloading-a-project) | Export the source ZIP and read it locally. For an [uploadable example](https://docs.overleaf.com/managing-projects-and-files/uploading-a-project), use `dist/overleaf-example.zip`. Pass `--main folder/paper.tex` when the entry point is ambiguous. |
| [GitHub and Mermaid](https://docs.github.com/en/get-started/writing-on-github/working-with-advanced-formatting/creating-diagrams) | The Markdown report embeds a directed graph and [mathematical expressions](https://docs.github.com/en/get-started/writing-on-github/working-with-advanced-formatting/writing-mathematical-expressions). The standalone HTML adds the synchronized reader and 3D controls. Review the contents before publishing. |
| [Crossref](https://www.crossref.org/documentation/retrieve-metadata/rest-api/) | The optional lookup sends selected DOIs to Crossref and checks the returned title and publication year. Inspect the [saved metadata](examples/demo/crossref.json). Verifying a claim still requires reading the publication. |

To retrieve metadata for the practice study's citation, use the following commands. The first command contacts Crossref.

```sh
python3 "$PAPER" crossref private/trial/source.json --keys karpicke2011 -o private/trial/crossref.json
python3 "$PAPER" render private/trial/source.json examples/demo/review.json --metadata private/trial/crossref.json -o private/trial
```

## Interpretation and limits

- The [version 3 contract](skills/paper-logic/references/contract.md) includes a runnable review. It distinguishes stated contributions from the reviewer’s synthesis. Describing a method and evaluating its effects are separate tasks. The 3D overview groups related work and findings. Open a claim’s evidence map to inspect the precise relation.
- A solid branch records the reviewer's stated relation. The node identifies the basis, such as a measurement, definition, formal axiom, assumption or calculation. Dashed lines mark qualifications, missing evidence and conflicts. The expanded node explains the step and its scope.
- An example illustrates a mechanism. A causal claim needs a design that supports causal inference. Keep unverified premises open. Structural validation cannot establish scientific truth or reproduce an experiment.
- The parser reads common UTF-8 LaTeX structures without executing the source. Arbitrary macros, embedded tables, floats and complex sentence boundaries require comparison with the original. Display equations are restored where possible with the bundled [KaTeX](https://katex.org/) renderer and native MathML. The [MIT license](skills/paper-logic/assets/math/LICENSE) accompanies the renderer.
- The standalone skill's PDF indexing uses Poppler's `pdftotext`. The host checks the draft against the pages, including column order and split words. Scans need OCR or a verified transcript. Exhibits use `pdftoppm` and a matching PDF. A LaTeX digest excludes external images and compiled PDFs.
- The HTML embeds manuscript text, review notes and any selected exhibits. The JSON and Markdown also contain private material. This repository excludes `private/` from Git. Check the ignore rules of any other project where you work.

## Development

Run `python3 -m unittest discover -s tests` from a source checkout. Use the [reading test](docs/ux-evaluation.md) to compare builds with a reader. Keep test notes private. Publishing a release is a separate decision.

Local app installs use the system developer tools and need no downloaded Python runtime. Release packaging is separate. Only maintainers preparing a self-contained distribution need the pinned [python-build-standalone archives](https://github.com/astral-sh/python-build-standalone/releases/tag/20261026). The packager checks their SHA-256 digests, combines the ARM and Intel executables, includes license notices, signs nested code before the app and tests first use with an empty home directory.

### Signing a future disk image

A drag-to-install DMG is a container. [Apple's distribution process](https://developer.apple.com/documentation/xcode/packaging-mac-software-for-distribution) requires a **Developer ID Application** identity and [notarization](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution/) for the standard verified download experience. This release ships source only for the Mac app.

After enrolling, create the [Developer ID certificate](https://developer.apple.com/help/account/certificates/create-developer-id-certificates/) in the signing Mac's Keychain. Save the notary credentials using the interactive prompt. Keep credentials and private keys out of Git, terminal history and chat.

```sh
security find-identity -v -p codesigning
xcrun notarytool store-credentials "paper-logic"
uv run --with dmgbuild==2.0.0 python3 tools/build_mac.py --dmg \
  --identity "Developer ID Application: YOUR NAME (TEAMID)" \
  --notary-profile "paper-logic"
```

The release path requires both signing arguments. It enables the hardened runtime, timestamps the signatures, submits the outer DMG, checks for acceptance, staples the ticket and validates the image. Test the resulting download on a clean Mac before publishing. A local layout preview made with `--dmg` alone is unnotarized. Do not attach it to a public release.

The [reader design notes](DESIGN.md) explain the typography, color roles and interaction checks. [Geist](https://github.com/vercel/geist-font) sets the English text and controls. The Latin variable font and its SIL Open Font License are included in [type.css](skills/paper-logic/assets/type.css). Other scripts use fonts available on the device. A reader needs no network connection or font installation.

To reproduce the embedded type from the project root, run the following commands. The builder verifies each package before reading the font files.

```sh
npm pack --ignore-scripts @fontsource-variable/source-serif-4@5.3.2 @fontsource-variable/ibm-plex-sans@5.3.1
python3 -B tools/embed_type.py .
```

The book spines beside Paper Logic use the Library Color artwork from [Microsoft Fluent System Icons](https://github.com/microsoft/fluentui-system-icons), rendered as a 96-pixel PNG. Controls use the Regular and Fill cuts of [Phosphor Icons](https://github.com/phosphor-icons/web). Roles appear as text. The logo, font subsets and MIT licenses travel with the reader in [icons.css](skills/paper-logic/assets/icons.css). The reader needs no external font or image service.

Only developers updating the logo and toolbar fonts need the following commands. Run them from the starter directory. [The build script](tools/subset_icons.py) verifies each archive digest before reading its contents.

```sh
npm pack @phosphor-icons/web@2.1.2
npm pack @fluentui/svg-icons@1.1.348
uv run --with fonttools --with brotli --with resvg-py==0.5.0 python3 tools/subset_icons.py phosphor-icons-web-2.1.2.tgz fluentui-svg-icons-1.1.348.tgz
```

The 3D view projects the argument through a perspective camera. A sparse background provides depth as the reader moves. The renderer measures each line of text, places labels around the links and keeps the stars in frame as the map turns at the default zoom. Labels are HTML buttons for keyboard navigation. The reader respects reduced motion and runs without external graphics libraries. The optional camera example illustrates motion with synthetic positions. Measurements come from the linked sources.

Run `python3 -B -m unittest discover -s tests` for the offline suite. Live paths use simulated CLI responses. Run `python3 tools/package.py` to build the skill ZIP, the example Overleaf ZIP and the full starter ZIP from explicit file lists. No manuscript directory is scanned.

The optional [browser test](tests/viewer.cjs) opens the saved example in a separate headless Chrome instance. It checks four viewport sizes, keyboard rotation, touch selection, label collisions, sentence navigation, author review, portable replies and exact source highlights across inline math. The [notebook test](tests/notebook.cjs) restarts a real loopback server while the page stays open. It uses a simulated provider and temporary storage. The [argument test](tests/argument.cjs) visits every indexed sentence, both ends of every edge, the sources of each node and the backup and import controls. The [full graph test](tests/network.cjs) checks labels, folds, direction, qualifications, source links and access to every relationship. The browser tests use an installed Chrome browser. To use a specific executable, set `CHROME_BIN`.

```sh
npm install --no-save --no-package-lock playwright-core@1.55.0
node tests/viewer.cjs
node tests/argument.cjs
node tests/network.cjs
node tests/notebook.cjs
node tests/library.cjs
node tests/browser.cjs
node tests/argument.cjs examples/moca4d/report.html
node tests/network.cjs examples/moca4d/report.html
```

The interface draws on [Frontend Design](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md) and [Impeccable](https://impeccable.style/docs). The reading pane uses selective highlights inspired by [Semantic Reader](https://allenai.org/blog/case-study-iterative-design-for-skimming-support-5563dbe0899e). The map keeps the active branch and source in view, drawing on [Kialo's discussion map](https://support.kialo-edu.com/en/hc/discussion-minimap/). The evidence review draws on the scientific-critical-thinking skill in Kassis, T., Agarwal, V., He, Y., Patel, D., & Brueckner, A. M. (2026), [Scientific Agent Skills: A Library of Procedural Knowledge for Research Agents](https://arxiv.org/abs/2609.00065).
