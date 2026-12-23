# Paper Logic

Read a paper beside a map of its argument. Select a claim to see which result supports it, what the authors assumed and where the reasoning stops. Every connection leads back to a passage.

**[Download for macOS](https://github.com/jeoncwcw/paper-logic/releases/latest/download/Paper-Logic-macOS-universal.zip)** &nbsp; / &nbsp; **[Get the Codex and Claude Code skill](https://github.com/jeoncwcw/paper-logic/releases/latest/download/paper-logic.zip)** &nbsp; / &nbsp; **[Try the offline example](https://github.com/jeoncwcw/paper-logic/releases/latest/download/report.html)**

![The manuscript beside its argument map. The highlighted sentence claims causation, while the map identifies self-selection as a competing explanation.](docs/argument-map.png)

In this fictional study, students who chose retrieval practice scored 1.7 points higher. Did the method cause the difference? Select the highlighted claim to trace the scores back to the study design. Students chose their own groups, so prior knowledge could also explain the result.

## Choose how to read

| | Skill in your existing chat | Mac app |
|---|---|---|
| Start with | A title, arXiv ID, PDF, LaTeX file or Overleaf ZIP | A public title, arXiv ID or local file |
| Analysis | Your current Codex or Claude Code session | A signed-in Codex or Claude Code CLI on your Mac |
| Requirements | Python 3.9+ and a supported host. PDF tools are optional for LaTeX | macOS 13+ on Apple silicon or Intel. Python is included |
| Reopen | Ask for the same title, even in a different chat | Choose a saved paper or open its `.paperlogic` file in Finder |

Both use the same local library. Choose its folder once. Opening a saved reading requires no new model request. You can use either version independently.

### Use the skill

Unzip [paper-logic.zip](https://github.com/jeoncwcw/paper-logic/releases/latest/download/paper-logic.zip). Put the entire `paper-logic` folder in the host's skills directory, then start a new chat.

| Host | Personal installation | Try this prompt |
|---|---|---|
| [Codex](https://developers.openai.com/codex/skills/) | `~/.agents/skills/paper-logic/` | `$paper-logic Attention Is All You Need` |
| [Claude Code](https://code.claude.com/docs/en/skills) | `~/.claude/skills/paper-logic/` | `/paper-logic Attention Is All You Need` |

From a clone, `python3 tools/install.py --personal --host both` installs both copies without overwriting existing skills. For a single host use `--host codex` or `--host claude`. The skill can offer the Mac app separately after saving a reading. It never installs the app on its own.

For a draft, attach the main `.tex` file or a project ZIP and the corresponding PDF. Ask the skill to work locally and check the figures against the compiled pages. The skill can use Poppler for PDF text and figure crops.

### Use the Mac app

1. Unzip [Paper Logic for macOS](https://github.com/jeoncwcw/paper-logic/releases/latest/download/Paper-Logic-macOS-universal.zip) and move **Paper Logic.app** to **Applications** or **~/Applications**. Open it and choose a library folder. Try **Explore a sample argument map** in an empty library without signing in.
2. For new analyses, install [Codex CLI](https://developers.openai.com/codex/cli/) or [Claude Code](https://code.claude.com/docs/en/setup). Sign in through the official CLI with your own eligible plan. In **Settings**, select one provider and choose **Check again**.
3. Enter a public paper title or choose **Add file**. Review the title, paragraph count and provider, then select **Analyze paper**. Longer papers run in stages. You can resume completed stages with the same provider.
4. Press **⌘L** to return to the library, **⌘O** to open a file or **⌘N** for notes while reading.

**First launch** — This release has a local ad hoc signature. It has no Apple Developer ID signature or notarization. macOS may block a downloaded copy. Review [Apple’s guidance](https://support.apple.com/en-us/102445) and the [release checksums](https://github.com/jeoncwcw/paper-logic/releases/latest/download/SHA256SUMS). You can also [build from source](GUIDE.md#development).

## Follow a paragraph

Select its margin number. Start with the main point, then follow each branch to see whether a sentence reports an observation, draws an inference or limits the conclusion. Compare two passages in the question bar or keep a note beside a sentence.

![The selected paragraph links its central inference to a measured difference and a possible alternative cause.](docs/paragraph.png)

[Explore the reader](GUIDE.md#try-the-example) &nbsp; / &nbsp; [Inspect the full graph](GUIDE.md#read-the-full-graph) &nbsp; / &nbsp; [Resume notes and conversations](GUIDE.md#keep-reading-across-chats) &nbsp; / &nbsp; [Review a draft](GUIDE.md#review-a-paper)

## What stays on your computer

- The library stores each edition under `papers/`, with a standalone `report.html`, a readable `Notes.md` export and the hidden notebook. Back up the entire library, including hidden files. A new source version keeps a separate notebook.
- The app and the skill's local reader share notes and saved conversations. Opening the HTML directly uses browser storage. Use **Backup** and **Import** to bring browser records into the shared notebook.
- Public title searches can send the query to arXiv. For private work, choose a file, disable arXiv search, or ask the skill for local lookup only.
- Analysis sends text to the selected provider. **Send** and **Reassess** also count toward your usage. The app runs the official CLI locally. It has no account server and stores no provider credentials. Eligibility, limits and data handling depend on [Codex](https://developers.openai.com/codex/auth/) or [Claude Code](https://code.claude.com/docs/en/legal-and-compliance).
- Treat the graph as a reading to check. Links are validated against the indexed text. External claims still need primary sources. PDF extraction can miss equations, columns and captions. For a LaTeX file or ZIP, put a PDF with the same base name beside it. The Mac app links pages when it can match the title, caption and reference. Use the skill with a matching PDF for precise crops and figure verification.

[Reader guide](GUIDE.md) &nbsp; / &nbsp; [Analysis format](skills/paper-logic/references/contract.md) &nbsp; / &nbsp; [Design](DESIGN.md) &nbsp; / &nbsp; [Releases](https://github.com/jeoncwcw/paper-logic/releases) &nbsp; / &nbsp; [Apache 2.0](LICENSE) &nbsp; / &nbsp; [Third-party notices](NOTICE)
