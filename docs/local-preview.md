# Try a change privately

**Use this preview to test a reading without opening your research library.** It runs from a local source folder. It includes the *Inside MoCA4D* excerpt and a fictional study. It does not need a provider login. Your published version keeps working.

## Open the preview

Already have **Paper Logic Preview**? Open it from the [profile folder](#where-your-trial-lives). If you work with an assistant, give it this request from the project folder.

> Run the local Paper Logic checks, then open the offline preview with the default profile. Keep my usual library and installed app untouched. Reuse one window. Do not publish anything.

To start it yourself, find the folder containing both `reader.py` and `tools/lab.py`. On a Mac, open **Terminal**. Type `cd` followed by a space, drag that folder into Terminal and press Return. Choose one command below, paste it and press Return. Use Python 3.9 or later.

| Where to try it | Run |
| --- | --- |
| In a browser | `python3 tools/lab.py trial` |
| In a separate Mac window | `/usr/bin/python3 tools/lab.py mac` |

For the Mac window, install Apple's Command Line Tools once. The preview is built from this checkout. Quit **Paper Logic Preview** before rebuilding. For the browser, keep the terminal open. Press Control+C there to stop the library. Use `--no-open` to prepare the app or print the private browser link without opening another window. Never share a local link.

These commands share the **default** profile. Use the same profile to return to your papers, collections, notes and saved discussions. If you previously used `--profile study1`, add it to the end of either command to reopen that library. Choose another name such as `--profile study2` for a fresh session. A changed build refreshes untouched sample files. Hand edits stay in place. Keep the Mac app in its profile folder so it can find its library.

The Mac preview builds the reader and PDF helper for the current Mac. On Apple silicon, the native check verifies both ARM64 executables and starts Python natively. To check Intel support, run the same suite on an Intel Mac. Keep architecture checks for universal archives separate from runtime tests. Running a second copy in translation can trigger a macOS compatibility warning.

## A first trial

If you want a tutorial, follow [Mark a sentence and find it tomorrow](reading-workspace.md). For an unprompted test, keep that guide closed and use the [observer worksheet](reader-trial.html) in a separate tab on the observer's device.

1. Choose **Inside MoCA4D**. Follow the argument to Table S3. Find a case where predicting motion helps and a case where it hurts.
2. Find the stationary comparison in paragraph 14, sentence 4. Select the words that matter. Choose a color, open the mark, then choose **Add note**. Write what you would change in a draft and save.
3. Write a question under the paper. Drag the top edge of the conversation, or select the handle to choose a size. Use **Try reply**. The answer is an example from the saved review. You can inspect the discussion that would continue in Codex. The preview cannot open Codex, search arXiv or start a live analysis.
4. Select **Library**. Put the paper in two collections. Open the second one, find the note and return to the sentence. Reopen the same profile. Choose **With notes**, search for a few words from your note and open the result. Check the highlighted words and the comment.

**Add paper** opens a saved HTML reading or a private reading copy in this profile. For the latter, [save the paper with its notebook](first-reading.md#move-your-notes-into-the-library) before importing. Use public examples for sessions with other people.

### Try two windows

Open **Inside MoCA4D** in the Mac preview. Choose **File → Open in Browser…**, then **Open in browser**. If the paper is already open, choose **Send to open tab**. Switch back to that paper within two minutes and choose **Open here**. Dismiss the offer to keep reading where you were. The app sends only the location within this paper. Both readers should show **Practice notes**. Change the color of a highlight in one window and look at the same sentence in the other. Bring the background window forward if necessary. The source, color and saved note should match. An unsent question should stay in the window where you typed it.

In the motion example, turn off **Car moves** and pause partway through. Send that position to the existing tab. Check the slider, toggles and selected object on both sides.

Try the [continuous highlighter](reading-workspace.md#mark-both-sides-of-a-comparison). Mark two phrases in the first window. After they appear in the other window, add a comment to the second one there. In the first window, try **Undo**. The reader should tell you the mark has changed. Check that the new comment survives a reload in both windows.

Click **Library** in that browser tab. It should take you back to the same practice library. Opening another paper should reuse the tab. Relaunching the browser reader checks for an open tab first. After closing the tab, wait a few seconds before relaunching.

You can also run both preview commands with the same profile name. A different profile is a separate library. A standalone HTML file labeled **Browser copy** has its own notebook.

## Read your own PDF in Preview

Use **connected Preview** to try the real workflow with a separate library. This mode can use your signed-in Codex or Claude Code when you request analysis or send a question. Opening a saved reading and switching layouts use no model calls.

```sh
python3 tools/lab.py preview             # Mac app
python3 tools/lab.py preview --browser   # Same Preview library
```

On the first run, use `--folder` followed by a dedicated folder path to choose the library. Keep it separate from the released app. Quit the Mac preview before rebuilding it. Use `--no-open` for a build that leaves the window closed.

Open a PDF from **Add paper** or find it on arXiv. Check the title and analysis options before starting. You can read while the map is being built. Try [the two reading layouts](reading-workspace.md#read-the-original-page) when the paper opens.

## Where your trial lives

| System | Profile folder |
| --- | --- |
| macOS | `~/Library/Application Support/Paper Logic Preview/default` |
| Linux | `~/.local/share/Paper Logic Preview/default` |
| Windows | `%USERPROFILE%\AppData\Local\Paper Logic Preview\default` |

On a Mac, open Finder and press **Shift + Command + G**. Paste the path above and press Return. For a named profile, replace `default` with the name you chose.

Keep the profile private. **Papers** contains the trial library. **private/ux-notes.md** is for observations with consent. The worksheet offers a Markdown download. Put it in **private** as well. Never put participants' names, manuscripts, transcripts or local paths in a public issue. Use the [test guide](ux-evaluation.md) to plan a session and rerun the task that failed.

## Check a local build

Run the standard library checks first. They use temporary homes. The second command adds the optional browser checks. They use public examples, mock providers and local test servers.

```sh
python3 tools/lab.py check
python3 tools/lab.py check --web
```

On Mac, **check** alone opens no browsers. **check --web** uses Chrome and tests notebook sync in two independent Chrome processes. Playwright WebKit can put a borderless example over other windows on a Mac even when running headless. To include that engine, use `python3 tools/lab.py check --webkit` on a dedicated test desktop. Other platforms keep both engines in **check --web**.

On a Mac with Command Line Tools, use `/usr/bin/python3 tools/lab.py check --native` for the actual app engine and system WebKit. It builds a temporary preview and follows an AV2 measurement into a note and a practice question. It returns to the library, reopens the note and checks the exact result sentence. It tests **Reopen Reading** with a draft follow-up and calls the WebKit recovery handler twice. The first call should restore the same question and source. An immediate repeat should return to the library. It keeps the window hidden and uses a disposable library. Add `--web` for Chrome or `--webkit` for both browser engines. The browser suite also simulates a page with unsaved edits during app shutdown.

For the manual pass, open a reading, save a note and try **File** → **Library**, **Reopen Reading** and **Close**. Return to the same paper and verify your words each time. Record which control a person uses to get back without prompting them.

### One-time browser test setup

The optional tests require a local Chrome, Node.js and two development packages. While online, install the pinned test tools into a cache outside the checkout. On macOS, use the following commands. On Linux use `$HOME/.cache/Paper Logic Preview` as the cache and install WebKit's system dependencies if needed.

```sh
CACHE="$HOME/Library/Caches/Paper Logic Preview"
npm install --prefix "$CACHE" --no-save --ignore-scripts playwright-core@1.66.1 axe-core@4.14.1
export PLAYWRIGHT_BROWSERS_PATH="$CACHE/browsers"
node "$CACHE/node_modules/playwright-core/cli.js" install webkit
```

The check command finds this cache automatically. To use an existing installation, set `NODE_PATH` to its node_modules folder, `PLAYWRIGHT_BROWSERS_PATH` to its browser cache and optionally `CHROME_BIN` to an existing Chromium executable. After setup, keep loopback available and disconnect the internet for an offline run. The test runner never installs tools or publishes a build.

### Extended reading

Run a bounded eight-hour session only when the machine can stay awake. It holds one headless reader open, edits an unsent question, resizes the chat, reconnects to a local test service and checks for duplicate answers. The same test runs in seconds if you omit both numbers. On a shared Mac desktop keep `ENGINE=chrome` for long runs.

```sh
export NODE_PATH="$CACHE/node_modules"
export PLAYWRIGHT_BROWSERS_PATH="$CACHE/browsers"
ENGINE=chrome node tests/long-session.cjs 480 48
```

To test a window left open past the managed reader's 12-hour idle limit, use
`ENGINE=chrome node tests/preview.cjs 735`. This checks a real local preview
with a saved highlight and an unsent question. It leaves the window alone
for 735 minutes, counting normal presence signals, then saves an offline
example reply and returns to the library. Keep the machine awake. A closed
or suspended tab can stop sending presence signals.

To exercise the background library that **Open in Browser** uses, run `ENGINE=chrome node tests/preview.cjs --managed 735`. The test returns to the same library after more than twelve hours on a paper. An active browser reader should keep its library available. Use `--managed 0` for a quick check.

For the opposite case, use `ENGINE=chrome node tests/preview.cjs --closed 735`. The temporary browser exits completely. Only the library stays open. The test checks that the reader stops after twelve hours without traffic, starts it from the library and verifies the exact highlight, note, topic membership and unsent question in the same browser profile. Use `--closed 0` for a fast browser restart without waiting for the timeout.

A passing test confirms the scripted behavior. For a release, also check the native window, keyboard and touch input, contrast, an actual reader's first attempt and the accuracy of claims against the paper. Leave any unobserved result marked **untested**. Keep changes local until someone explicitly approves publication.
