<h1 align="center">Logify the Paper</h1>

<p align="center"><strong>Paper Logic</strong> puts a research paper beside a map of its argument.<br>
Select a claim to read the exact sentences, experiments and assumptions behind it.</p>

<p align="center">
  <a href="https://github.com/jeoncwcw/paper-logic/releases/latest/download/report.html"><strong>Try MoCA4D offline</strong></a>
  &nbsp; &nbsp; <a href="#get-started">Install</a>
  &nbsp; &nbsp; <a href="GUIDE.md">Reader guide</a>
  &nbsp; &nbsp; <a href="https://github.com/jeoncwcw/paper-logic/releases/latest">Downloads</a>
</p>

[![MoCA4D and its first figure beside a five-step argument from the research question to the limit of the evidence.](docs/argument-map.png)](https://github.com/jeoncwcw/paper-logic/releases/latest/download/report.html)

**When does predicting object motion help?** Open the downloaded MoCA4D sample in a browser. Select **Test**, then **Limit**. The result reverses when the object stops moving. [Read the paper](https://arxiv.org/abs/2611.34370).

## Get started

**Ask Codex or Claude Code to install it.** Copy this request into a chat with local terminal access.

> Install Paper Logic from https://github.com/jeoncwcw/paper-logic for Codex and Claude Code. On a Mac, include the locally built app using `python3 tools/install.py --with-app`. On other systems use `python3 tools/install.py --skill-only`.

**Or use the terminal.** You need Python 3.9 or later. [Download the source](https://github.com/jeoncwcw/paper-logic/releases/latest/download/paper-logic-starter.zip) or clone it.

```sh
git clone --depth 1 https://github.com/jeoncwcw/paper-logic.git
cd paper-logic
python3 tools/install.py
```

The installer adds both skills. On macOS it asks once whether to build the app in `~/Applications` using [Apple Command Line Tools](GUIDE.md#build-the-mac-app).

| Where to start | What to do |
| --- | --- |
| Codex | In a new chat, type `$paper-logic MoCA4D` |
| Claude Code | In a new chat, type `/paper-logic MoCA4D` |
| Browser | Run `python3 reader.py` from the source folder. No installation required. |
| Mac app | Open **Paper Logic**. Enter a title, arXiv ID, PDF, LaTeX file or Overleaf ZIP. |

Choose a library folder once. `Paper Logic.md` links your last reading, papers and notebooks across chats. Select a paragraph to see [how its sentences fit together](GUIDE.md#try-the-example).

New analyses use your current chat or a signed-in CLI. Model usage may apply. Saved readings open offline. [Data and model settings](GUIDE.md#providers-and-privacy) &nbsp; / &nbsp; [Skill ZIP](https://github.com/jeoncwcw/paper-logic/releases/latest/download/paper-logic.zip) &nbsp; / &nbsp; [Apache 2.0](LICENSE) &nbsp; / &nbsp; [Notices](NOTICE)
