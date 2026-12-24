# Your first paper

[Paper Logic](../README.md) &nbsp; / &nbsp; [Full guide](../GUIDE.md) &nbsp; / &nbsp; [Download the example](https://github.com/jeoncwcw/paper-logic/releases/latest/download/report.html)

Using the local preview? [Start with the practice library](reading-workspace.md).

**Try one question.** Imagine filming a parked car from a moving bus. The car moves across the screen. How can you tell whether the car itself moved?

[MoCA4D](https://arxiv.org/abs/2611.34370) tackles that problem. We’ll use a few pages from the paper to check a claim, find its limit and leave a note for tomorrow.

## Open the example

1. In the Paper Logic folder, open **examples** and then **moca4d**. If you’re reading this on GitHub, [download the published example](https://github.com/jeoncwcw/paper-logic/releases/latest/download/report.html) and open **Downloads**.
2. Double-click **report.html**. If you see code, right-click the file and choose **Open With** and your browser. You can skip sign-in and installation.
3. Look for **Inside MoCA4D**. The paper is on the left. On the right, **Overview** tells the story in five steps. On a phone the paper sits above the map. Scroll the lower pane to find **4 Test**.

## Find the exception

In **Overview**, click **4 Test**. Look for **365 to 299 mm**. These numbers tell us how far off the predicted corners of a box were. A smaller error means the corners landed closer to the right place.

Click **Next** to reach **5 Limit**. What changed? When the object stayed still, the simpler choice worked better on all four datasets. It assumed the object hadn’t moved.

Choose **Read** under **5 Limit**. The paper highlights the sentence that starts *“On static pairs…”* in paragraph **14**. It’s sentence **4** in that paragraph. In the download you may also see **S46**, its number in the whole sample.

## Check a sentence

Suppose you wrote **“Predicting motion improves every measurement.”** Would you keep it?

1. In **Paragraph flow**, choose **2 Qualifies**. On a phone, scroll up in the lower pane. **AV2** is short for Argoverse 2. The corner error went down, but the rotation error went up.
2. Open **Table S3** in the first sentence. Choose **Read data** if available, or **Actual size** to enlarge the image. Find **Dynamic frame pairs** and read the **AV2** row. The arrow goes from assuming no object motion to predicting it. A lower number is better. Corner error fell from 365.33 to 298.62 mm. Rotation error rose from 0.217° to 0.305°.
3. Close the table. Choose **4 Limits** in the map to return to the case where the object stands still. Read **Summary** to see how the two cases fit together.

![Paragraph 14 and five connected ideas. Sentence 2 qualifies the result. Sentence 4 limits it to moving objects.](paragraph.png)

A more precise sentence would be **“For moving objects in AV2, predicting motion reduced next-frame corner error from 365 to 299 mm.”** Compare it with the paper before using it.

## Keep your notes

1. With **4 Limits** selected, choose **Notes → New note**. In a narrow window, choose the **+** beside **Conversations**. Check that the quote begins *“On static pairs…”*.
2. Write *Does this hold when the object stops?* Choose **Save note**.
3. Look at the bottom of **Notes**. If it says **Saved in this browser**, choose **Export → Save reading copy**. This keeps a copy of your paper and notes together.
4. Reopen the same file in the same browser. Select **Notes**, then the quote or source link on your note to find the sentence again.

If a skill saved a note for you, look for **Notes.md** in the same folder as **report.html**. To edit that note, open the paper from **Library**. Opening the HTML file directly shows this browser’s notes.

### Find a highlight again

Select a few words in the paper and choose a color. For several passages, turn on **Highlight** above the paper, drag across each passage and choose **Done**. [Try both sides of the MoCA4D comparison](reading-workspace.md#mark-both-sides-of-a-comparison).

In a paper, open **Notes**. Once you have two entries, choose **All notes → Green highlights** and **Recent first → Paper order**. Now you can follow just those passages from the beginning. Select a quote to see the words in context.

Forgot which paper it was? Open **Library → With notes**. Choose a highlight color, then a collection if you have one. Leave the search box empty to see them all. Pick **Read passage** to open the exact words. **Library** returns to the same list.

### Move your notes into the library

If the Mac app and browser open the same paper in the same library folder, highlights, notes and saved conversations update automatically. To try it, choose **File → Open in Browser…** in the Mac reader. Choose **Open in browser**. Already have the paper open? Choose **Send to open tab** and switch back to that tab within two minutes. Select **Open here** to follow the link. Highlight a sentence, then change the color in the other window. Drafts stay where you wrote them.

If you see **Sync paused**, keep that window open and choose **Retry**. Wait for **Saved locally** before making a full backup. **Save partial JSON** only keeps the entries available in that window. If two edits can’t be combined, check both versions in **Notes** before deleting either one.

If you opened **report.html** directly, the label **Browser copy** means your notes live in that browser. Move them before you clear browser data.

1. Finish any drafts. Choose **Notes → Export → Save reading copy** in the original browser.
2. In the [library](#i-want-a-library-in-my-browser-or-on-my-mac), choose **Add paper → Choose file** and select the downloaded **.paperlogic** file.
3. Check the title, destination and counts before importing. Open **Notes** and select a quote to check its location.

Importing the same highlight twice leaves one mark. If you changed its color here, that color stays. If you edited the note in both places, you can read both versions.

Keep the file private. It includes the manuscript and saved conversations. You can also choose **JSON backup** to move just your notebook, then **Notes → Import** on the same manuscript. Choose **Markdown** for a text file you can read anywhere. The example and the full paper have separate notebooks.

## Follow the evidence

Select **Argument map → Overview → 4 Test → Trace evidence**. In **Precise map**, choose a connecting line for the reason or a sentence link for the authors’ words. **Figures** opens the tables and illustrations. In a narrow window, look for the picture icon by Search.

For the numbers above, use **Table S3**. It tests a single step between two frames. **Table S9** measures a separate tracking experiment. Check the table and units before you use a number in your own writing.

## Bring your own paper

Choose one way to start.

### I already use Codex or Claude Code

Paste this request into a chat that can run local commands.

```text
Install the Paper Logic skill from https://github.com/jeoncwcw/paper-logic
for this AI tool using tools/install.py. Ask before adding the optional Mac app.
```

Start a new chat. Attach a PDF or provide the path to a LaTeX project. A ZIP is handy when your project has more than one file. For a private draft, say *Use the attached file only. Skip public search.* Then ask for one thing you can check.

| In | Try |
| --- | --- |
| Codex | `$paper-logic Read my attached draft. Which claim most needs evidence?` |
| Claude Code | `/paper-logic Read my attached draft. Where does the introduction promise more than the results show?` |

For a published paper, try `$paper-logic MoCA4D` or `/paper-logic MoCA4D`. This requests the **full paper**. Its notes stay separate from the **Inside MoCA4D** example.

### I want a library in my browser or on my Mac

1. Find the folder with `reader.py` in it. If you need a copy, [download the starter ZIP](https://github.com/jeoncwcw/paper-logic/releases/latest/download/paper-logic-starter.zip) and open it.
2. Open a terminal in that folder. On a Mac, open Terminal, type `cd` and a space, drag the folder into Terminal and press Return.
3. With Python 3.9 or later, type `python3 reader.py` and press Return. Keep the terminal open. For a Mac app instead, follow the [local build instructions](../GUIDE.md#build-the-mac-app).
4. On **Choose a library folder**, pick a private folder. For practice, select **Open sample** or open **Inside MoCA4D** from your library.
5. Select **Add paper**. For a file on your computer, use **Choose file**. For an online paper, enter its title or arXiv link under **Find on arXiv** and press **Search arXiv**. Check the authors, then choose **Download PDF**. [See the full steps](../GUIDE.md#add-a-paper).
6. Open **Check extracted text**. Check the title, page order and one measurement. In **Settings**, check the AI account and model. Choose **Analyze paper** when ready.

The separate [offline preview](local-preview.md#open-the-preview) opens saved readings only. Use the regular library to analyze your own paper.

The skills use the AI in your chat. The app and browser library use a signed-in Codex or Claude Code command-line tool. An analysis or question can send text to that provider and use your plan. For private work, check the [data and model settings](../GUIDE.md#providers-and-privacy) first. You can read a saved analysis offline.

## Pick up tomorrow

Open **Library** in the browser reader or press **⌘L** in the Mac app. Choose the same title. In a new AI chat, use the skill and ask *Resume my last paper and show me the passage I wrote about.*

Your library folder contains **Paper Logic.md**, a list of readings and notes. Keep the whole folder together, including hidden files. Opening a saved HTML file directly uses your browser’s own storage. Open it through the library to keep using the shared notebook.

[Ask about two passages](../GUIDE.md#discuss-the-reasoning) &nbsp; / &nbsp; [Read the full graph](../GUIDE.md#read-the-full-graph) &nbsp; / &nbsp; [Report a confusing step](ux-evaluation.md)
