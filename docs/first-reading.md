# Your first paper

[Paper Logic](../README.md) &nbsp; / &nbsp; [Full guide](../GUIDE.md) &nbsp; / &nbsp; [Download the example](https://github.com/jeoncwcw/paper-logic/releases/latest/download/report.html)

**Try one question.** Imagine filming a parked car from a moving bus. The car moves across the screen. How can you tell whether the car itself moved?

[MoCA4D](https://arxiv.org/abs/2611.34370) tackles that problem. We’ll use a few pages from the paper to check a claim, find its limit and leave a note for tomorrow.

## Open the example

1. Click **[Download the example](https://github.com/jeoncwcw/paper-logic/releases/latest/download/report.html)**. Save the file. You can skip the sign-in and installation steps.
2. Open **Downloads**. Double-click **report.html**. If you see code, right-click the file and choose **Open With** and your browser.
3. Look for **Inside MoCA4D**. The paper is on the left. On the right, **Overview** tells the story in five steps. On a phone the paper sits above the map. Scroll the lower pane to find **4 Test**.

## Find the exception

In **Overview**, click **4 Test**. Look for **365 to 299 mm**. These numbers tell us how far off the predicted corners of a box were. A smaller error means the corners landed closer to the right place.

Click **Next** to reach **5 Limit**. What changed? When the object stayed still, the simpler choice worked better on all four datasets. It assumed the object hadn’t moved.

Choose **Read** under **5 Limit**. The paper highlights the sentence that starts *“On static pairs…”* in paragraph **14**. It’s sentence **4** in that paragraph. In the download you may also see **S46**, its number in the whole sample.

## Check a sentence

Suppose you wrote **“Predicting motion improves every measurement.”** Would you keep it?

1. In **Paragraph flow**, choose **2 Qualifies**. On a phone, scroll up in the lower pane. **AV2** is short for Argoverse 2. The corner error went down, but the rotation error went up.
2. Open **Table S3** in the first sentence. Find **Dynamic frame pairs** and read the **AV2** row. The arrow goes from assuming no object motion to predicting it. A lower number is better. Corner error fell from 365.33 to 298.62 mm. Rotation error rose from 0.217° to 0.305°.
3. Close the table. Choose **4 Limits** in the map to return to the case where the object stands still. Read **Main point** to see how the two cases fit together.

![Paragraph 14 and five connected ideas. Sentence 2 qualifies the result. Sentence 4 limits it to moving objects.](paragraph.png)

A more precise sentence would be **“For moving objects in AV2, predicting motion reduced next-frame corner error from 365 to 299 mm.”** Compare it with the paper before using it.

## Keep your notes

1. With **4 Limits** selected, choose **Notes → New note**. Check that the quote begins *“On static pairs…”*.
2. Write *Does this hold when the object stops?* Choose **Save note**.
3. Look at the bottom of **Notes**. If it says **Saved in this browser**, choose **Backup**. Keep the downloaded JSON file with your reading.
4. Reopen the same file in the same browser. Select **Notes**, then the quote or source link on your note to find the sentence again.

A backup holds your saved notes and conversations. To move them, open the **same edition** in the other browser or the library and choose **Notes → Import**. Pick the JSON backup. **Markdown** gives you a copy to read in a text editor. Keep both files private.

## Follow the evidence

Select **Argument map → Overview → 4 Test → Trace evidence**. In **Precise map**, choose a connecting line for the reason or a sentence link for the authors’ words. **Figures** opens the tables and illustrations.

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

1. [Download the starter ZIP](https://github.com/jeoncwcw/paper-logic/releases/latest/download/paper-logic-starter.zip). Open the ZIP and find the folder with `reader.py` in it.
2. Open a terminal in that folder. On a Mac, open Terminal, type `cd` and a space, drag the folder into Terminal and press Return.
3. With Python 3.9 or later, type `python3 reader.py` and press Return. Keep the terminal open. For a Mac app instead, follow the [local build instructions](../GUIDE.md#build-the-mac-app).
4. At **Where should your papers live?**, choose a private folder. For practice, select **Explore the MoCA4D sample** or open **Inside MoCA4D** under **Saved papers**.
5. For your own work, choose **Add file…** and select your PDF, TeX file or ZIP. Check the title and page order. In **Settings**, check the AI account and model. Choose **Analyze paper** when ready.

The skills use the AI in your chat. The app and browser library use a signed-in Codex or Claude Code command-line tool. An analysis or question can send text to that provider and use your plan. For private work, check the [data and model settings](../GUIDE.md#providers-and-privacy) first. You can read a saved analysis offline.

## Pick up tomorrow

Open **Library** in the browser reader or press **⌘L** in the Mac app. Choose the same title. In a new AI chat, use the skill and ask *Resume my last paper and show me the passage I wrote about.*

Your library folder contains **Paper Logic.md**, a list of readings and notes. Keep the whole folder together, including hidden files. Opening a saved HTML file directly uses your browser’s own storage. Open it through the library to keep using the shared notebook.

[Ask about two passages](../GUIDE.md#discuss-the-reasoning) &nbsp; / &nbsp; [Read the full graph](../GUIDE.md#read-the-full-graph) &nbsp; / &nbsp; [Report a confusing step](ux-evaluation.md)
