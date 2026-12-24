# Mark a sentence and find it tomorrow

[Paper Logic](../README.md) &nbsp; / &nbsp; [Preview setup](local-preview.md) &nbsp; / &nbsp; [Full guide](../GUIDE.md)

Imagine you’re writing “Predicting motion always helps.” A parked car makes you pause. Find the evidence, mark the words that change your mind and leave yourself a reminder.

These steps use the **local preview**. It comes with two practice papers and a sample reply. You can try everything on this page without an account or an internet connection.

## Open the practice library

Open **Paper Logic Preview** on your Mac. If it hasn’t been built yet, ask your coding assistant to do this from the project folder.

> Open the Paper Logic offline preview in one window. Use the default practice library. Keep my normal app and research folder untouched.

You can also run `python3 tools/lab.py trial` in the project folder. Leave the terminal open. For help, see [preview setup](local-preview.md#open-the-preview).

## Read the original page

With a matching PDF in [connected Preview](local-preview.md#read-your-own-pdf-in-preview), try these four steps.

1. Choose **Paper Logic** at the top. Drag the divider to the right to fit more words on each line.
2. Choose **PDF** to check the typeset page. Use **Column** on a two-column page or zoom in. Click the percentage to fit the whole width again.
3. Click a claim on the map to see its evidence. Click a matched sentence on the page to explore the paragraph.
4. Select a few words and choose a highlight color. Open the margin marker to add a note. Switch layouts to see the same passage.

You can use yellow, green, blue, purple, orange, rose, teal or slate. In the library, choose **With notes** and filter by color.

If a sentence cannot be placed reliably, use **Paper Logic** to check the words and add a note. The layout switch requires a matching local PDF and a working page renderer. A standalone HTML copy keeps the reflowable text and its own browser notes.

## Find the exception

1. Click **Inside MoCA4D**. Start in **Overview**.
2. Choose **Test**, then **Next**. Read **Limit**. The car can move across your video even while it stands still on the street.
3. Choose **Read**. You arrive at paragraph 14. Find the sentence beginning *“On static pairs…”*. The authors got lower errors on these pairs by assuming the object stayed put.

**What should you change?** The result depends on whether the object moves. The word *always* goes too far. You can inspect the comparison in **Figures** under Table S3.

### See what changes when the object stops

1. Choose **Map → Overview → Test**. Switch to **Precise map**, then **3D**. The result you chose stays selected.
2. Choose **3. Limit** or the star labelled **Static pairs favor zero motion**. Read the matching sentence in paragraph 14.
3. Switch back to **Precise map**. The two **Limits** arrows show which conclusions need a condition. Click **¶14, sentence 4** in the centre to return to the static pairs sentence.

## Leave a note where it matters

1. Drag across *“the identity transform gives lower errors”* and choose green.
2. Click the mark in the margin. Choose **Add note**.
3. Type *“Qualify the claim for moving pairs only.”* Choose **Save note**, then close **Notes**.

![The exact words in paragraph 14 are marked in green. The margin marker opens a small panel with Add note. The paragraph map stays visible.](notes-at-source.png)

Clicked the wrong sentence? Open the marker again, choose **Move** and click the new sentence. You can also choose a sentence from the list. **Remove highlight** leaves your written comment in place.

On a Mac, use **File → Open in Browser…** to see the same passage in your browser. Change green to blue there. Return to the app and check the words and your note. They should still be together, now in blue.

### Mark both sides of a comparison

Click **Highlight** above the paper. In a narrow window, look for the highlighter near Search or Figures. Choose yellow. Drag over *“dynamic frame pairs”* and then *“static pairs”*. On a touch screen, select each phrase and tap yellow. **Undo** removes the last mark. **Done** returns to reading. Try **Notes → All notes → Yellow highlights** to read the two conditions together.

## Put the same paper in two collections

1. Choose **Library** at the top of the reader. Choose **Details** next to **Inside MoCA4D**. In a narrow window, click the arrow at the right edge of the title row.
2. Under **Collections**, choose **New collection**. Type *Geometry* and choose **Create**.
3. Choose **Edit**, then **New collection** again. Name it *Revision*. Both boxes should now be checked.
4. Uncheck *Geometry*. The paper is still in *Revision* and **All papers**. You have one copy and one set of notes.

To add several papers to *Revision*, open that collection and choose **Manage papers**. Check a second paper and choose **Done**. Each check saves immediately. If the same edition is in two folders, one check adds both copies. Open the folder where you wrote your note to read it again.

![Paper details shows Geometry and Revision checked for the same paper. The note and its exact quote are visible below.](collections.png)

## Come back and ask a question

1. Select *Revision*. On a phone, close **Paper details** first, then open the menu above the papers. Choose **Details**, then **Read passage**. Check that the same green words are in view.
2. Click the green mark and choose **Ask**. Check the words beside your question. Paper Logic uses the selected passage and keeps your written note private. Type *“Why would a stationary object need a different assumption?”*
3. Choose **Try reply**, shown as a send arrow on a phone. The preview shows a practice answer. On a wide screen, drag the Mini window by its title bar or choose **Dock** to read below the paper. If space is tight, the conversation docks automatically.
4. Open **Sources** and select a passage. Find the same words in the paper, then compare them with the **AI interpretation** on the card. Choose **Back to text** to return to your place.
5. **Save as note** keeps the answer with its references. **Continue in Codex** shows what you could take into another chat. The preview keeps the other app closed.

To see your notes again, open **the same preview profile**. Saved entries stay in its private practice folder. An unfinished question stays on this device in the same browser or app.

## Find a note when you forget the paper’s name

Choose **Library**, then **With notes**. Type *moving pairs only* and press Return. Look for a location such as **¶14, sentence 4**. This means the fourth sentence of paragraph 14. Choose **Read passage** to see it in context. **View note** shows your comment. Choose **Library** again to get back to these results.

If you remember the color instead of the words, clear the search box. Choose **Green highlights** and the *Revision* collection. Select **Read passage**. Choose **Library** to return to the same list.

Remember your question instead? Choose **All notes**, turn on **Include saved conversations** and search for *different assumption*. Choose **Open conversation** below the question to see the saved exchange. **Read passage** takes you to the sentence you asked about. Both paths return to these results with **Library**. If you have saved a conversation but have no notes yet, try **Search saved conversations** after a title search. Unsent drafts stay out of search.

Inside a paper, choose **Notes**, then **Conversations**, to see earlier discussions about that paper.

### Tell two identical words apart

Search the paper for *“On AV2, corner error”*. Choose the word *error* twice, once after *corner* and once after *rotation*. Mark both blue. From **Library → With notes**, choose **Blue highlights**. The first result you saved shows a drop from 365 to 299 mm. The other shows a rise of 0.088°. Open **Match 2 of 2** to jump to the rotation result. The numbers describe positions in the sentence, even when the most recent entry appears first.

## Take a number back to the sentence

Open **Inside MoCA4D**. Choose Search at the top, or press `/`. Type `298.62` and select the Table S3 result. The outlined cell compares corner errors on moving AV2 frame pairs. The second number is smaller, so the corners were closer to their true positions.

![Corner error falls from 365.33 to 298.62 mm in the selected AV2 row. The rotation error to its right rises from 0.217 to 0.305 degrees.](table-reading.png)

1. Choose **Read result**. Check the second sentence of paragraph 14. The authors rounded the numbers. What happened to rotation?
2. Open Table S3 again. Choose **Read data**, then select **0.217 → 0.305**. This error increased. Try the arrow keys to move between values and Space to select one.
3. Choose **Note on value**. Write *“Mention the rotation cost as well.”* Save it and open the table link on the note. The same cell should be outlined.

In the library, search **With notes** for *rotation cost*. **Open source** takes you to that exact value. **View note** opens your comment.

### Follow a limitation back to the table

Search for `+0.386` and open the AV2 result in Table S9. Choose **Trace argument**. The map explains why the authors qualify their claim about rotation. Follow the **Table S9** link beside that explanation to see the same value and its interval. Check the unit before quoting it. Table S9 reports a change in rotation-motion error during tracking in degrees per second. Table S3 reports rotation error for one step in degrees.

**Show image** lets you check the printed table. **Ask about value** uses the selected number with its row, column and table. **Read in context** returns to the table’s citation when the reading has no specific result sentence for that value.

## Check an edit before you write it

In the practice study, open **Discussion** and choose the sentence that says retrieval practice *caused* better retention. Open **Review**. If you wonder why causation is uncertain, choose **Evidence**. The students chose their own method. Prior knowledge could also explain the difference.

1. Expand **related passages** and select the sentence about prior knowledge.
2. Choose **Add note** and write “Report the score difference and explain who chose the method.”
3. Save it. Open the Paper Logic heading in the note to see the critique. Your words and the original sentence stay separate.
4. **View review** returns to the same check. **Read paragraph** opens the source. Go back to return to the sentence you started from.

## When you have your own paper

1. Start the regular library with `python3 reader.py`. Choose a private folder once.
2. Select **Add paper → Choose file** for a PDF, LaTeX file or Overleaf ZIP. If you see several TeX files, choose the one that starts your paper. For a public paper, you can also [search arXiv](../GUIDE.md#add-a-paper).
3. A saved paper opens directly. For a new one, open **Check extracted text** and find one result. Are the numbers there? If you see the supplement instead of the paper, choose **Change main file**.
4. Check the provider, model and number of stages before **Analyze paper**. **Cancel** stops the job. To reuse saved stages, choose the same model when you return. A different model starts a separate analysis. Reloading the browser library reconnects while the job is still running.
5. To read, start in **Overview**. Follow a result to its sentence. Open a linked table and choose **Read in context** to return.
6. To revise, return to **Library**, open **Details** and choose **Review draft**. Jump to the sentence behind one concern and decide whether you need a narrower claim or stronger evidence.

The regular library can use your signed-in Codex or Claude Code account. Review the [privacy guide](../GUIDE.md#providers-and-privacy) before analyzing an unpublished draft. For a saved discussion, see [how to continue in the Codex app](../GUIDE.md#continue-in-the-codex-app).
