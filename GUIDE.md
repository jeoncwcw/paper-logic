# Reading and reviewing a paper

[Install the skill or download the Mac app](README.md)

Paper Logic is a reading and research editing skill for Codex and Claude Code. It places a LaTeX manuscript beside an interactive argument map. A short reading introduces the central argument in order. Follow it into a precise map of the claims, contributions, measurements, assumptions and limits. Type below the paper to ask a question, or save a note beside its source. The skill writes the review in English by default.

The host session supplies the analysis. Python indexes the manuscript, validates the links and builds a standalone HTML file. You can read it offline without an inference server or a dedicated GPU. Ask about any sentence or interpretation in the AI session you already use. An optional local reader connects to a signed-in CLI for an in-page conversation.

## Read a paper by title

Once installed, type the skill name and the title in your existing AI chat.

| Host | Example |
| --- | --- |
| Codex | `$paper-logic Attention Is All You Need` |
| Claude Code | `/paper-logic Attention Is All You Need` |

The skill checks saved readings and local manuscripts first. For a new public paper it looks for an exact title on [arXiv](https://info.arxiv.org/help/api/user-manual.html) or verifies an accessible copy through the host's search. A short name or an arXiv ID also works. Add an author or year when several papers share a name. For an unpublished paper, use a local file or say “local only”.

On first use, choose a library folder. The app and both skills use the location in `~/.paper-logic/settings.json`. The library keeps its index in `.paper-logic/library.json`, downloaded preprints in `.paper-logic/downloads/` and the readings in `papers/`. Keep all of these directories together when you move a library. Repeating a request in a different project reopens the same edition. An unavailable folder prompts you to reconnect or choose another one.

To set a location explicitly, replace the example path with a folder of your own. Use a private folder outside any public repository.

```sh
PAPER=skills/paper-logic/scripts/paper.py
python3 -B "$PAPER" library --set "$HOME/Documents/Paper Logic"
python3 -B "$PAPER" library --list
python3 -B "$PAPER" title -- "Retrieval Practice and Delayed Recall"
```

The `title` command only resolves the source. The host session writes the analysis. A plain `render` publishes a complete reading and its notebook in the selected folder. Use `-o` for an explicit separate export. Developers can isolate a session with the `PAPER_LOGIC_HOME` environment variable. Unset it to return to the selected library.

## Try the example

Download [the interactive reader](examples/demo/report.html) and open it in a modern browser. The example describes a fictional study of learning strategies. All student counts and scores are illustrative.

1. Read [Overview](examples/demo/report.html#map) from the question to the limit. The retrieval group scored higher after one week. The groups chose how to study, so the comparison leaves open a role for prior knowledge. Select a step to find its original sentence.
2. Open [Claims](examples/demo/report.html#claims) to separate the authors' contribution from their causal claim. Follow the question about causation to see where the claim exceeds the design.
3. Select a node in the [full graph](examples/demo/report.html#network/causal). The [precise map](examples/demo/report.html#precise/causal) puts it at the center of its connections. Select a line to see the reasoning, a neighboring node to follow it, or a sentence number to open the original passage. **Browse** searches nodes, links and paragraphs. Filter links by **Needs attention** to find uncertain steps.
4. Select [paragraph 5](examples/demo/report.html#paragraph/p5/s12). Start at **Main point**. Select a connected sentence to see its role and why it matters, then read **What the rest adds**. Click the title below the paper to jump to that graph. When several nodes use the same sentence, choose **Switch node**.
5. Choose **3D**. The brightest point marks the thesis. Mint points represent contributions. Choose **Explore** to open the questions behind a claim. Each question introduces its answer before the numbered sources. Use **Read claim** for the written explanation.
6. Open **Review** to compare a proposed revision with the relevant passages. **Claim scope**, **Flow** and **Evidence** collect the qualifications, writing transitions and source checks. Mark reviewed items as you go.
7. Type in the question bar under the paper. **Compare** pairs the current selection with another original sentence. **Notes** holds saved passages and conversations. Choose **Save as note** under a reply to keep an editable copy with its references. **View conversation** returns to the exchange that led to the note.

In 3D, drag or use the arrow keys to rotate. Scroll, pinch or use the plus and minus keys to zoom. **Rotate** starts a slow turn. **Reset view** or the Home key restores the opening view. Position and brightness distinguish reading levels and carry no measure of evidential strength.

**Expand map** fills the reader area. Where labels would collide, focus or tap a star to reveal its name. Close the explanation or press **Esc** to clear the selection. Reviews with secondary findings offer **Show all**. On small screens this also expands the map. **Show less** restores the split view. Use **All questions** or **Full map** to move back one level.

Follow arrows from the source to the point it informs. A dashed amber line flags an issue or qualification. A dotted line points to context such as a definition or an experimental condition. Choose **Close** or press **Esc** to dismiss a relationship explanation. Source links use manuscript-wide sentence IDs. The center shows the paragraph and the local sentence number.

### Read the full graph

[Branches](examples/demo/report.html#network/causal/s12) puts the main claim between the work and its evidence. Each arrow names the relationship it represents. In this example, a difference in recall only partly supports a causal explanation. Select **Partly supports** to read why. Choose a sentence number to open the source or **Ask about link** to discuss this inference with its two passages.

- A node count opens the statements folded into that branch. [All nodes](examples/demo/report.html#network/causal/s12/all) unfolds every branch. **Other links** includes the connections that cross between branches. Select a title for its focused diagram.
- Drag the map or its miniature to move. Use the selector beside the miniature to jump to a named node. The arrow keys move between nodes when a title has focus. Follow the relationship below the selector to move one step toward the main claim. Select **Branches** or **Fold all** to return.
- In the manuscript, select a linked sentence to locate its nodes without leaving the graph. The selector lists the roles of a shared sentence. The margin number opens the paragraph analysis. On phones, **Show manuscript** restores the split view.

Use `#map` for the overview, `#precise` to inspect a claim, `#network` for the full graph or `#galaxy` for 3D. The example accepts `#galaxy/causal/caused/s13` to open the alternative explanation in the discussion. Use `#paragraph/p5/s12` for a specific sentence, `#review/cause` for a revision, `#ask/summary:p5` for a question, or `#citation/1` for a cited work in the example. When included, use `#figure/1`, `#table/S3` or `#motion` to open an exhibit or a camera illustration. These addresses select passages already in the saved review and make no model requests.

Select a paragraph in the paper or choose **Paragraph** (**Read** on a phone). Start at the center of **Paragraph flow**. Each branch names a sentence’s role and the idea it contributes. Select a sentence or its line to highlight the source and read how it connects to the central point. A single key sentence sits at the center. When several sentences carry the point, a short synthesis sits there and the key numbers link to the originals. Background paragraphs use **Context**. Open **In reading order** to check the transitions around the selected sentence.

**Connections in the paper** shows the selected sentence’s direct references first. Select the relationship to read why it matters, the title to follow a node or the source to read the exact sentence. Use the paragraph number above the analysis to return to the summary and the sentence number to return to the selected explanation. **Follow text** keeps the analysis aligned as you scroll. **J** and **K** move through paragraphs.

Use **/** to search text, a paragraph such as `p5`, or a sentence such as `s12`. **Esc** returns to the prior view. The divider adjusts the reading area. On narrow screens the manuscript sits above the map. Review scope, source coverage and instructions are in the information menu.

The same example includes the [LaTeX project](examples/manuscript/main.tex), [review data](examples/demo/review.json), [Markdown report](examples/demo/report.md) and [Mermaid graph](examples/demo/diagram.mmd).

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

Run `python3 -B skills/paper-logic/scripts/paper.py start examples/demo/report.html --browser`. Add `--agent codex` or `--agent claude` for an installed CLI. Omit `--browser` when your host controls a tab. The command reports the verified private address and whether a tab is active. The launcher reuses a matching reader and avoids opening a duplicate while a tab is active. The server runs on loopback, exits after 12 idle hours and creates no login item. To end it sooner use `python3 -B skills/paper-logic/scripts/paper.py stop examples/demo/report.html`.

## Discuss the reasoning

### In your current Codex or Claude session

Open the saved HTML file. Type below the paper or select text and click **Ask about this**. To discuss a paragraph summary, use the conversation icon beside it. **In the manuscript** previews relevant source sentences. Select **Compare** to pair the selection with another passage. Click **Copy question** and paste the prompt into your AI chat. Paste the JSON reply into Paper Logic and choose **Add reply**. Each excerpt links to a sentence, section and paragraph. **Context** reopens the selection and sources. Follow-up questions retain recent turns.

To test the round trip without a model, open [the example reader](examples/demo/report.html#ask/s12), choose **Compare** and select the first sentence in Methods (s6). Enter “Does the design justify a causal claim?” and choose **Copy question**. Paste the contents of [the sample reply](examples/demo/reply.json) into the reply field. Select its second quotation to locate the exact passage, including both group sizes. This sample belongs to the fictional study.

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

## Rebuild the demo offline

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

To retrieve metadata for the public example's citation, use the following commands. The first command contacts Crossref.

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

The Mac build needs Python 3.9 or later and Apple's Command Line Tools. Run `python3 -B tools/build_mac.py`. The first build downloads pinned interpreter archives from [python-build-standalone](https://github.com/astral-sh/python-build-standalone/releases/tag/20261026) and checks each SHA-256 digest. The build combines the ARM and Intel executables, uses the system WebKit and PDFKit frameworks, includes license notices and tests first use with an empty home directory. It signs the app locally and writes `dist/Paper-Logic-macOS-universal.zip`.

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
```

The interface draws on [Frontend Design](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md) and [Impeccable](https://impeccable.style/docs). The reading pane uses selective highlights inspired by [Semantic Reader](https://allenai.org/blog/case-study-iterative-design-for-skimming-support-5563dbe0899e). The map keeps the active branch and source in view, drawing on [Kialo's discussion map](https://support.kialo-edu.com/en/hc/discussion-minimap/). The evidence review draws on the scientific-critical-thinking skill in Kassis, T., Agarwal, V., He, Y., Patel, D., & Brueckner, A. M. (2026), [Scientific Agent Skills: A Library of Procedural Knowledge for Research Agents](https://arxiv.org/abs/2609.00065).
