# The Paper Logic reader

[Your first reading](docs/first-reading.md) &nbsp; / &nbsp; [Get started](README.md#get-started) &nbsp; / &nbsp; [Try MoCA4D](#try-the-example) &nbsp; / &nbsp; [Your library](#keep-reading-across-chats)

The left pane holds the paper. The right pane shows the argument, paragraph structure, evidence checks and your notes. **Overview** gives you a first reading. **Precise map** lets you audit the reasoning. Start with the browser, the skill or the Mac app. All three can share one local library.

## Choose how to run it

Download the [source bundle](https://github.com/jeoncwcw/paper-logic/releases/latest/download/paper-logic-starter.zip), extract it and open a terminal in `paper-logic-starter`. A Git checkout works too. Use Python 3.9 or later. The browser library and skill require no Python packages.

| Goal | Run from the source folder |
| --- | --- |
| Read in a browser without installing anything | `python3 reader.py` |
| Install both personal skills and choose whether to add the Mac app | `python3 tools/install.py` |
| Install both skills and build the Mac app together | `python3 tools/install.py --with-app` |
| Install just the Codex skill | `python3 tools/install.py --host codex --skill-only` |
| Install just the Claude Code skill | `python3 tools/install.py --host claude --skill-only` |
| Build just the Mac app | `python3 tools/build_mac.py --install` |

A personal skill lives in `~/.agents/skills/paper-logic` for Codex and `~/.claude/skills/paper-logic` for Claude Code. Restart the host or begin a fresh chat. On a Mac, the interactive installer offers the app once. Declining or using `--skill-only` saves your choice. You can still use `--with-app` later. Unattended installs only build the app with that flag. Existing copies are kept. A host that only copies a skill directory cannot run the project installer. Use the combined command above for both.

### Browser library

Keep the terminal open. **Explore the MoCA4D sample** loads a short reading without sign-in. Choose **Add file** for a PDF, self-contained TeX file, Overleaf ZIP, saved `report.html` or `.paperlogic` shortcut. If a project includes several files, upload them as a ZIP. On a Mac with developer tools, select a PDF with the same base name alongside the TeX file or ZIP to include matching pages. The combined file limit is 100 MiB.

The library runs on `127.0.0.1`. Keep the private address to yourself. Use **Library** to return in the same tab. A second invocation prints the active URL. Use `python3 reader.py --no-open` when an AI host controls the tab. Press Ctrl+C to end the library. Managed paper sessions close after 12 hours of inactivity.

The source launcher can build a small, temporary PDFKit helper on a Mac with Command Line Tools. Other systems need Poppler's `pdftotext` for PDF indexing. PDF text extraction can miss columns, equations and tables. Check the source pages before relying on the analysis.

### Build the Mac app

Use a Mac with macOS 13 or later, Apple silicon or Intel. Install [Apple Command Line Tools](https://developer.apple.com/documentation/xcode/installing-the-command-line-tools) with `xcode-select --install` if needed. Finish the Apple installer, then run the command above. No Apple Developer Program membership is needed to build on your own Mac.

The installer compiles the reader and PDF helper from this source tree, uses the Python interpreter supplied by the developer tools and verifies the local signature. It writes **~/Applications/Paper Logic.app**. It leaves Gatekeeper enabled and makes no system-wide changes. Keep the developer tools installed. The Mac app opens saved papers from Finder through `.paperlogic` shortcuts. Use **⌘L** for the library, **⌘O** for a file and **⌘N** for a note. **⌘R** reconnects a saved reading after a long sleep without starting a new analysis.

To update, quit the app. Move the previous app and the skill folders you plan to update to a backup location outside Applications and the host skill directories. Rerun the installer from the new source. Keep your library folder and `~/.paper-logic` in place.

### Providers and privacy

- The skill analyzes a paper in the active AI chat. Change that model in your host. A saved reading needs no new model request.
- The app and browser library use your installed [Codex CLI](https://developers.openai.com/codex/auth/) or [Claude Code](https://code.claude.com/docs/en/setup). Sign in with your own eligible account through the official CLI. In **Settings**, select a provider and choose **Check again**. Paper Logic stores no provider secrets. Usage, availability and processing depend on the provider and plan. See [Claude Code terms](https://code.claude.com/docs/en/legal-and-compliance).
- For Codex, choose a model in **Settings** or before **Analyze paper**. The list comes from the installed CLI. **Codex default** works when the CLI has no catalog. An unavailable explicit choice must be changed. The question bar also lets you switch models for a reading. Explicit Codex model IDs are saved with replies.
- **Analyze paper** sends indexed text, formulae and relevant analysis context to the selected provider. Long papers use multiple stages. Each can retry once after validation failure. **Cancel** stops the current job. Resume with the same paper, provider and model to reuse completed stages. Changing the model does not rewrite a saved reading.
- A public title search may send your query to arXiv. For private drafts choose **Add file**, disable arXiv search or ask the skill to work locally. The browser library keeps file imports in the library's hidden `.paper-logic/imports` directory. Keep the entire library private, including hidden folders.
- Directly opening a standalone HTML reading uses local browser storage. Use **Backup** and **Import** to move those notes into the shared library.

To manage the Codex CLI choice without the app, list the available model IDs, select one or restore the CLI default. The preference is stored in `~/.paper-logic/codex-model.json` for a standard installation.

```sh
PAPER=skills/paper-logic/scripts/paper.py
python3 -B "$PAPER" models
python3 -B "$PAPER" models --set MODEL_ID
python3 -B "$PAPER" models --default
```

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

Open [the MoCA4D sample](https://github.com/jeoncwcw/paper-logic/releases/latest/download/report.html) locally, or choose **Explore the MoCA4D sample** in the library. *Inside MoCA4D* is a guided excerpt from [Changwoo Jeon and Jongyoo Kim's paper](https://arxiv.org/abs/2611.34370). It has its own edition and notebook. Ask for `MoCA4D` or `2611.34370` to work with the full paper.

1. Start in **Overview**. Follow the two causes of image motion. Select **Test** to see how the authors isolate object motion and **Limit** to find the stationary-pair result.
2. In **Claims**, compare the contribution of Star Optimization with the claim about motion accuracy. The abstract compares Star to Kalman filtering of the same observations. The camera-only control changes the predicted object transform inside Star.
3. In **Precise map**, select the main claim. Each connection has a direction and a reason. Select an arrow to inspect the inference or a sentence number to read the source. **Browse** searches nodes, links and paragraphs. **Needs attention** isolates uncertain links.
4. Select paragraph 14. **Main point** explains where predicted motion helps. Select sentence 2 to see why more accurate corners can coexist with worse rotation. Compare sentence 4 for the stationary case.

![The five sentences of the MoCA4D one-step experiment around their central finding.](docs/paragraph.png)

5. Use **Figures** to inspect Table S3 and Table S4. **3D** locates the main claim, contributions and findings. **Explore** opens a question and the numbered passages behind its answer.
6. Open **Review** to compare the percentages in the abstract with the means printed in Table S6. The difference in the last decimal warrants a check against unrounded measurements.
7. Ask a question below the paper. **Compare** adds a second passage. Choose **Save as note** under a reply to keep an editable copy with its references. **View conversation** returns to the discussion.

In 3D, drag or use the arrow keys to rotate. Scroll, pinch or use the plus and minus keys to zoom. **Rotate** starts a slow turn. **Reset view** or the Home key restores the opening view. Position and brightness distinguish reading levels and carry no measure of evidential strength.

**Expand map** fills the reader area. Where labels would collide, focus or tap a star to reveal its name. Close the explanation or press **Esc** to clear the selection. Reviews with secondary findings offer **Show all**. On small screens this also expands the map. **Show less** restores the split view. Use **All questions** or **Full map** to move back one level.

Follow arrows from the source to the point it informs. A dashed amber line flags an issue or qualification. A dotted line points to context such as a definition or an experimental condition. Choose **Close** or press **Esc** to dismiss a relationship explanation. Source links use manuscript-wide sentence IDs. The center shows the paragraph and the local sentence number.

### Read the full graph

**Branches** places the main claim between the work and the evidence. For example, the one-step control holds the previous box and the camera estimate fixed. Select a link from the stationary pairs to see why this result limits the claim. Use **Ask about link** to discuss the inference with both passages.

- A node count opens the statements folded into that branch. **All nodes** unfolds every branch. **Other links** includes the connections that cross between branches. Select a title for its focused diagram.
- Drag the map or its miniature to move. Use the selector beside the miniature to jump to a named node. The arrow keys move between nodes when a title has focus. Follow the relationship below the selector to move one step toward the main claim. Select **Branches** or **Fold all** to return.
- In the manuscript, select a linked sentence to locate its nodes without leaving the graph. The selector lists the roles of a shared sentence. The margin number opens the paragraph analysis. On phones, **Show manuscript** restores the split view.

Use `#map` for the overview, `#precise` to inspect a claim, `#network` for the full graph or `#galaxy` for 3D. The MoCA4D sample accepts `#network/motion3d/s9` for the main claim, `#paragraph/p14/s44` for the AV2 trade-off, `#table/S3` for the one-step results and `#motion` for the illustration. Navigate within your local copy. These addresses select saved passages and make no model requests.

Select a paragraph in the paper or choose **Paragraph** (**Read** on a phone). Start at the center of **Paragraph flow**. Each branch names a sentence’s role and the idea it contributes. Select a sentence or its line to highlight the source and read how it connects to the central point. A single key sentence sits at the center. When several sentences carry the point, a short synthesis sits there and the key numbers link to the originals. Background paragraphs use **Context**. Open **In reading order** to check the transitions around the selected sentence.

**Connections in the paper** shows the selected sentence’s direct references first. Select the relationship to read why it matters, the title to follow a node or the source to read the exact sentence. Use the paragraph number above the analysis to return to the summary and the sentence number to return to the selected explanation. **Follow text** keeps the analysis aligned as you scroll. **J** and **K** move through paragraphs.

Use **/** to search text, a paragraph such as `p5`, or a sentence such as `s12`. **Esc** returns to the prior view. The divider adjusts the reading area. On narrow screens the manuscript sits above the map. Review scope, source coverage and instructions are in the information menu.

A separate fictional study used in the tests includes the [LaTeX project](examples/manuscript/main.tex), [review data](examples/demo/review.json), [Markdown report](examples/demo/report.md) and [Mermaid graph](examples/demo/diagram.mmd).

## Review a paper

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

### In your current Codex or Claude session

Open the saved HTML file. Type below the paper or select text and click **Ask about this**. To discuss a paragraph summary, use the conversation icon beside it. **In the manuscript** previews relevant source sentences. Select **Compare** to pair the selection with another passage. Click **Copy question** and paste the prompt into your AI chat. Paste the JSON reply into Paper Logic and choose **Add reply**. Each excerpt links to a sentence, section and paragraph. **Context** reopens the selection and sources. Follow-up questions retain recent turns.

To test the round trip without a model, open [the fictional practice study](examples/demo/report.html#ask/s12), choose **Compare** and select the first sentence in Methods (s6). Enter “Does the design justify a causal claim?” and choose **Copy question**. Paste the contents of [the sample reply](examples/demo/reply.json) into the reply field. Select its second quotation to locate the exact passage, including both group sizes. This sample belongs to the fictional study.

The skill can also obtain the same context directly in your host session. A sentence ID, such as `s13`, identifies an original sentence. `summary:p5` identifies the generated summary for paragraph 5. The [contract](skills/paper-logic/references/contract.md) lists additional keys.

```sh
PAPER=skills/paper-logic/scripts/paper.py
python3 "$PAPER" context examples/demo/report.html --target step:causal:1:1 --compare s6
python3 "$PAPER" context examples/demo/source.json examples/demo/review.json --target step:causal:1:1 --compare s6
```

### Directly in the reader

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
| **Send** | The question, selected text, an optional second sentence, up to ten source passages with relevant equation text and citation or exhibit titles, up to eight argument links and the latest four turns with this provider. The image stays local. |
| **Reassess** | One paragraph and its equations, a neighboring sentence on each side, the title, section, claims and contributions. The analysis updates for the local session. |
| **Copy question** | No direct request. The prompt goes to the clipboard for you to send. |

Each live CLI request uses the selected provider's account and data policies. Usage limits or charges may apply. The reader stores no API credentials. It rejects unknown sentence IDs and displays the full source sentence if a quoted phrase does not match. Verify a reply against its evidence. The reader saves conversations and review marks locally, separately from the TeX and exported reader.

To request reassessment whenever you select a new paragraph, explicitly add `--review-on-click`. The toolbar lets you pause it. A successful refresh is cached for that local server session. Ctrl+C stops the server.

## Keep reading across chats

The local reader saves **Notes**, **Conversations** and review marks in `.paper-logic/<source_id>/` beside the report. Run it with a CLI as above or choose manual handoff to the current chat.

```sh
PAPER=skills/paper-logic/scripts/paper.py
python3 "$PAPER" open examples/demo/report.html --agent host
```

Select text and choose **Note**, or use the pen beside the question bar. Save with **⌘ Enter** or **Ctrl Enter**. **This paragraph** filters entries by their source, comparison or cited passages. Pin a note, search your records, follow a quotation or choose **Continue conversation**. Starting a new question thread leaves old threads available. Confirmed deletion removes the chosen record from this notebook.

In another Codex or Claude chat, ask Paper Logic to resume the same report and read the relevant local records. For example, “Continue my notes on examples/demo/report.html. Check what the study design lets us infer in S12.” The skill uses the same source index and can retrieve a small set of entries.

```sh
python3 "$PAPER" notes examples/demo/report.html --recent 5 --json
python3 "$PAPER" notes examples/demo/report.html --sentence s12 --json
python3 "$PAPER" notes examples/demo/report.html --find "prior knowledge"
python3 "$PAPER" notes examples/demo/report.html --sentence s12 --title "Scope" --add "Check group selection in S6."
```

A note has an `id` and each saved exchange has a `thread` ID. Use `#notes/ID` or `#conversations/THREAD_ID` at the end of the private reader address to revisit one. `--sentence s12` matches entries anchored to S12, compared with S12 or citing S12. `--thread THREAD_ID --json` retrieves the turns in order. A question draft and its selection are kept in the current browser until sent or cleared.

The canonical notebook is `notebook.json`. A library reading also has a visible `Notes.md` export with relative links. Edit entries in the reader. Existing unrelated Markdown files are left alone. Moving the report requires keeping its hidden notebook directory. Keep these records, the private address and exports out of public repositories. A different source digest starts a separate notebook. Recheck locations when a manuscript changes.

Opening the standalone HTML directly stores records and drafts in the current browser when available. Choose **Backup** there and **Import** in the local reader to move saved records between browsers or onto disk. Drafts remain browser-local. A **Markdown** download is a readable copy. Check the save status at the foot of Notes before closing if the server stopped.

If the local reader restarts at its saved private address, the open tab renews its connection before retrying an expired local authorization. A failed provider login still requires a valid sign-in. Ambiguous network failures leave the question available for manual retry. Automatic replay is limited to an authorization failure that occurs before a provider is invoked.

## Figures, tables and citations

Use a matching local PDF and verified crop regions, or supply individual LaTeX graphics by label. The skill records the correct page, number, caption and source sentences in the [review data](skills/paper-logic/references/contract.md). PNG and JPEG files work directly. PDF rendering needs Poppler's `pdftoppm`. Example options for a paper with a figure labeled `fig:design` follow.

```sh
python3 "$PAPER" render private/review/source.json private/review/review.json --pdf paper.pdf -o private/review
python3 "$PAPER" render private/review/source.json private/review/review.json --graphic fig:design=figures/design.png -o private/review
```

Figures appear in the text. On a phone, a figure above the abstract opens from its caption line. Use the **Figures** gallery beside Search or a numbered reference to inspect the artwork and tables. Use the arrow keys to browse or choose **Read in context** to return to the relevant passage. Select a citation number to see the cited title, where the manuscript uses it and any checks linked to that specific work.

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

The [reader design notes](DESIGN.md) explain the typography, color roles and interaction checks. [Source Serif 4](https://fontsource.org/fonts/source-serif-4) sets the English manuscript. [IBM Plex Sans](https://fontsource.org/fonts/ibm-plex-sans) sets the review and controls. The Latin variable fonts and their SIL Open Font Licenses are included in [type.css](skills/paper-logic/assets/type.css). Other scripts use fonts available on the device. A reader needs no network connection or font installation.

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
