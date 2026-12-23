<h1 align="center">Paper Logic</h1>

<p align="center"><strong>Logify the documents you read and write.</strong><br>
Follow a claim from the argument map to the sentence, figure or experiment behind it.</p>

<p align="center">
  <a href="https://github.com/jeoncwcw/paper-logic/releases/latest/download/report.html"><strong>Download the MoCA4D example</strong></a>
  &nbsp; &nbsp; <a href="docs/first-reading.md">First reading</a>
  &nbsp; &nbsp; <a href="#get-started">Install</a>
  &nbsp; &nbsp; <a href="GUIDE.md">Full guide</a>
</p>

[![Inside MoCA4D. The paper and Figure 1 sit beside a five-step argument, from the question to the limits of the evidence.](docs/argument-map.png)](docs/first-reading.md)

## Does predicting motion always help?

Find the answer in [MoCA4D](https://arxiv.org/abs/2611.34370). You can try the example offline without installing anything or signing in.

1. [Download `report.html`](https://github.com/jeoncwcw/paper-logic/releases/latest/download/report.html) and double-click it. **Inside MoCA4D** opens in your browser.
2. In **Overview**, click **4 Test**, then **Next**. The same prediction that helps locate a moving object can hurt when it stands still.
3. Choose **Read** under **5 Limit**. Paragraph 14 opens to the sentence that starts *“On static pairs…”*.

**Writing a paper?** Click a paragraph to see [which sentences support or qualify its main point](docs/first-reading.md#check-a-sentence). Use **Notes** to save a revision beside its source.

## Get started

For your own papers, paste this into a Codex or Claude Code chat with terminal access.

```text
Install Paper Logic from https://github.com/jeoncwcw/paper-logic using tools/install.py.
On a Mac, ask me before building the optional app. Keep any existing library.
```

Start a new chat and try one of these.

| In | Type |
| --- | --- |
| Codex | `$paper-logic MoCA4D` |
| Claude Code | `/paper-logic MoCA4D` |

Choose a private folder once. Ask for the same paper later to reopen your reading and notes. The example is an excerpt. Asking for the full paper can use your AI plan.

<details>
<summary><strong>Prefer the browser, the Mac app or a terminal?</strong></summary>

[Download the starter](https://github.com/jeoncwcw/paper-logic/releases/latest/download/paper-logic-starter.zip), unzip it and open a terminal in the folder containing `reader.py`. With Python 3.9 or later, run one command.

| Goal | Command |
| --- | --- |
| Open the browser library | `python3 reader.py` |
| Install the two skills | `python3 tools/install.py --skill-only` |
| Install both skills and [build the Mac app locally](GUIDE.md#build-the-mac-app) | `python3 tools/install.py --with-app` |

Open **Add file…** to choose a PDF, LaTeX file or Overleaf ZIP. New analyses in the app and browser library require a signed-in Codex or Claude Code CLI.

</details>

[Keep your notes](docs/first-reading.md#keep-your-notes) &nbsp; / &nbsp; [Privacy and models](GUIDE.md#providers-and-privacy) &nbsp; / &nbsp; [Give feedback](docs/ux-evaluation.md) &nbsp; / &nbsp; [Downloads](https://github.com/jeoncwcw/paper-logic/releases/latest) &nbsp; / &nbsp; [Apache 2.0](LICENSE) &nbsp; / &nbsp; [Notices](NOTICE)
