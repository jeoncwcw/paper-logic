<h1 align="center">Paper Logic</h1>

<p align="center"><strong>Logify the documents you read and write.</strong><br>
Read the original PDF beside its argument map. Follow a claim to the evidence and spot gaps in your draft.</p>

<p align="center">
  <a href="https://github.com/jeoncwcw/paper-logic/releases/latest/download/report.html"><strong>Try the reader offline</strong></a>
  &nbsp; &nbsp; <a href="#get-started">Get started</a>
  &nbsp; &nbsp; <a href="GUIDE.md">Guidebook</a>
  &nbsp; &nbsp; <a href="CHANGELOG.md">What’s new</a>
</p>

[![A result in the paper beside its map. The map connects a lower corner error to the experiment, a worse rotation estimate and the case where the result reverses.](docs/argument-map.png)](docs/first-reading.md)

**Try it in a minute.** [Download report.html](https://github.com/jeoncwcw/paper-logic/releases/latest/download/report.html) and double-click it. In **Overview**, choose **Test → Trace evidence**. Click a connection to see why it matters, or a sentence number to read the original words. This [MoCA4D excerpt](docs/first-reading.md) works offline without an account.

## Read, question and revise

<table>
<tr>
  <td width="50%" valign="top"><a href="docs/first-reading.md#check-a-sentence"><strong>Understand a paragraph</strong></a><br>Click a paragraph to see the main point and what each sentence adds.</td>
  <td width="50%" valign="top"><a href="docs/reading-workspace.md#check-an-edit-before-you-write-it"><strong>Review a draft</strong></a><br>Find a claim that goes too far. Compare the suggested edit with your words.</td>
</tr>
<tr>
  <td><a href="docs/paragraph-flow.png"><img src="docs/paragraph-flow.png" alt="Five sentences support, qualify or explain the central finding."></a></td>
  <td><a href="docs/review-a-draft.png"><img src="docs/review-a-draft.png" alt="A review flags a causal claim in a study where students chose their own method."></a></td>
</tr>
<tr>
  <td width="50%" valign="top"><a href="docs/reading-workspace.md#take-a-number-back-to-the-sentence"><strong>Check a number</strong></a><br>Select a table cell. Check the original image and jump to the sentence that uses it.</td>
  <td width="50%" valign="top"><a href="docs/reading-workspace.md#see-what-changes-when-the-object-stops"><strong>Explore in 3D</strong></a><br>See why a parked car seems to move. In this example, you control the camera and the car.</td>
</tr>
<tr>
  <td><a href="docs/table-reading.png"><img src="docs/table-reading.png" alt="Table S3 highlights the AV2 corner error and links to the result."></a></td>
  <td><a href="docs/motion-example.png"><img src="docs/motion-example.png" alt="The camera and teal car move past a parked car. Both cars shift in the inset."></a></td>
</tr>
<tr>
  <td width="50%" valign="top"><a href="GUIDE.md#directly-in-the-reader"><strong>Ask about a passage</strong></a><br>Keep the answer beside the paper. Open Sources and click a quote to see it in context.</td>
  <td width="50%" valign="top"><a href="docs/first-reading.md#keep-your-notes"><strong>Leave a note in the margin</strong></a><br>Highlight the exact words. Pick a color and pin a thought beside them.</td>
</tr>
<tr>
  <td><a href="docs/question-evidence.png"><img src="docs/question-evidence.png" alt="The Mini window shows a reply and a source card. The same words are highlighted in the paper."></a></td>
  <td><a href="docs/highlight.png"><img src="docs/highlight.png" alt="A green highlight with a note to narrow the claim to moving objects."></a></td>
</tr>
</table>

**[See the full graph](GUIDE.md#read-the-full-graph)** to trace other claims, contributions and gaps. **[Organize your library](GUIDE.md#organize-your-library)** by topic. One paper can live in several collections. Search your notes and saved replies to pick up where you left off. [Recover a saved map](GUIDE.md#choose-how-much-to-analyze) after an interruption or [restore a paper from Trash](GUIDE.md#restore-a-deleted-paper).

## Get started

**In Codex or Claude Code**, paste this into a chat with terminal access.

```text
Install Paper Logic with tools/install.py
from https://github.com/jeoncwcw/paper-logic
Keep my library. Ask before building the Mac app.
```

Start a new chat. Type `$paper-logic MoCA4D` in Codex or `/paper-logic MoCA4D` in Claude Code. Replace the title with your own paper or a file path. Choose a private folder once. Ask for the same paper later to reopen it.

**For the browser or Mac**, [download the starter](https://github.com/jeoncwcw/paper-logic/releases/latest/download/paper-logic-starter.zip), unzip it and open a terminal in the folder containing `reader.py`. Use Python 3.9 or later.

- **Browser** — Run `python3 reader.py`.
- **Mac** — [Build the app](GUIDE.md#build-the-mac-app) and install both skills with `python3 tools/install.py --with-app`.
- **Already installed?** Follow the [update steps](GUIDE.md#update-an-existing-skill) to keep a backup.

Open **Find a paper** in the Mac app or browser library. Search by title or choose **Add paper**.

- **Have a file?** Select **Choose file** for a PDF, LaTeX file or [Overleaf ZIP](https://github.com/jeoncwcw/paper-logic/releases/latest/download/overleaf-example.zip).
- **Have a title or link?** Under **Find on arXiv**, enter a title, keywords, an arXiv ID or an arXiv link. Select **Search arXiv**, check the authors and choose **Download PDF**.

Open **Check extracted text** and look for a sentence you know. You can do this without an account. For analysis and live questions, [sign in to the Codex or Claude Code CLI](GUIDE.md#providers-and-privacy). Your plan’s usage limits apply.

Choose **Start with the map** for a first read. You can read while the map builds, switch between **PDF** and **Paper Logic**, and add [paragraph analysis](GUIDE.md#choose-how-much-to-analyze) later. Writing a draft? Check **Include author review** before starting.

The app, browser library and skills share saved highlights, notes and replies in the same local folder. You can [restore deleted papers](GUIDE.md#restore-a-deleted-paper) from **Trash**. A standalone HTML file saves them in that browser. [Move a reading into your library](docs/first-reading.md#move-your-notes-into-the-library).

[Practice offline](docs/reading-workspace.md) &nbsp; / &nbsp; [Give feedback](docs/ux-evaluation.md) &nbsp; / &nbsp; [Downloads](https://github.com/jeoncwcw/paper-logic/releases/latest) &nbsp; / &nbsp; [Apache 2.0](LICENSE) &nbsp; / &nbsp; [Notices](NOTICE)
