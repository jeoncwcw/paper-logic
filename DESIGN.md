# Reading a paper in Paper Logic

A reader should be able to point to the paper's answer, find the sentence that supports it and identify a condition under which the answer changes. An author needs to make the same trip in reverse, starting with a sentence that might overstate the evidence.

## What makes an interface feel AI-generated?

[Cambridge Dictionary](https://dictionary.cambridge.org/dictionary/english/ai-slop) uses *AI slop* to describe low-quality digital material made with AI. This broad definition gives a designer little guidance. [Nielsen Norman Group's evaluation of AI prototyping](https://www.nngroup.com/articles/ai-prototyping/) identifies more concrete problems. Familiar layouts can miss the needs of a particular task. Weak grouping, inconsistent emphasis and predictable styling can obscure relationships.

For this reader, the warning sign is that a visitor remembers the interface more clearly than the claim. Check whether a reader can distinguish quoted text from interpretation, tell how a result was obtained and find a qualification without opening several panels. A typeface or color alone tells us nothing about how a design was made.

## One passage, one question

| What the reader wants to know | What appears first | What a selection reveals |
| --- | --- | --- |
| What is the paper arguing? | The question, one answer and a short reading path | Each step leads to its source, the next step or the precise map |
| How do we know? | A precise map centered on one conclusion or result | Its tables, incoming reasons and the claims it informs |
| How do the findings fit together? | The central claim, contributions, comparisons and limits on one graph | Each verb reveals the two passages and the reason for connecting them |
| How do the branches fit together? | A graph of all recorded connections | The selected node, its neighbors and any uncertain steps. Browse also indexes paragraphs without a claim node. |
| How does this paragraph work? | The central point connected directly to each sentence | Select a branch for its role and source. Check transitions separately in reading order. |
| What should I revise? | One issue and its primary passage | Related passages, proposed wording, reasoning and relevant exhibits |
| Can I check an interpretation? | The question bar under the original text | Compare two excerpts and follow a reply back to its exact sources |
| Where did I leave off? | A local notebook for the current source | Reopen a conversation from a note, follow its evidence and continue the discussion |

Keep the manuscript in place when changing the question. Match a quotation to the source before highlighting it. When the match fails, show the enclosing sentence. Keep the original text intact. Give a cited design precedent and a measured improvement separate explanations.

## Reading order

State a problem in concrete language, explain the idea and identify a test and its boundary. Each step should make sense before any expansion. Keep contributions, test protocols, results and inferences distinct in the precise map. Route a related result based on another metric through its own evidence. Place the source table beside the numbers it documents.

Place the paragraph's main point at the center. A single central sentence can occupy the center itself. For multiple key sentences, ground the synthesis in numbered links and keep all the individual statements visible. For background, name the context. Give each branch a local sentence number, a short role and an idea. Selecting it shows its relationship to the central point and the underlying sentence. Keep adjacent transitions under **In reading order** so a change of subject cannot be mistaken for weak evidence.

Use one connection diagram for a selected sentence and a selected node. Its center names the point in plain language. A neighboring title changes the center, the line explains the relationship, and the source opens the exact passage. Keep contextual branches dotted and label their purpose. Every relationship remains readable without color or hover. On small screens, keep the selected point first.

In **Full graph**, keep the role, a readable statement and a source on every node. **Branches** starts with directly linked contributions and findings, then puts a decisive test beside a boundary case where possible. Each visible arrow has a recorded direction. A fold counts additional nodes. It gives no estimate of evidential strength. In **All nodes**, include each statement once, emphasize the path through the selected point and keep extra links available at both ends. Moving the viewport changes the position marker in the miniature. It leaves the layout intact.

A selected sentence and its comparison use warm and cool highlights. A quoted substring gets a stronger highlight. Label source connections directly in the analysis typeface. Use text for roles and reserve icons for actions. Reserve quotation styling for the paper’s words.

## Type and color

Use [Source Serif 4](https://fontsource.org/fonts/source-serif-4) for the English paper, verbatim excerpts and the central proposition. Use [IBM Plex Sans](https://fontsource.org/fonts/ibm-plex-sans) for analysis, captions, navigation and reference labels. Let the browser render MathML with its math fonts. Keep the Latin fonts and their licenses inside the report so the layout works offline. Device fonts cover additional scripts.

| Visual role | Value | Reading cue |
| --- | --- | --- |
| Paper and analysis | `#FFFEFA` and `#F6F5EF` | Two adjacent surfaces with a single divider |
| Text | `#222D28` | Dark ink and weight changes for hierarchy |
| Current location | `#A4371F` and `#FFE0CA` | Active tab, numbered step, margin rule and one selected passage |
| Sources | `#1B625E` | Underlined references, named tables and source links |
| A qualification | `#8A5013` on paper, `#FFB58D` in the map | An explicit explanation and a dashed branch |
| Spatial map | `#0C191E` to `#152D32` | A quiet night sky behind HTML labels. Mint marks contributions and warm white marks the central claim. |

In the 3D overview, use one legend to distinguish kinds of points. In an evidence branch, label the basis at the point when space permits. The selected point always has a text explanation. Keep neighboring methods legible while inspecting a result. Depth and brightness help navigation. They carry no confidence score.

## Keep the evidence in reach

| Reader task | Pattern worth borrowing | What to check here |
| --- | --- | --- |
| Skim the argument | [Google Scholar PDF Reader](https://scholar.googleblog.com/2024/11/ai-outlines-in-scholar-pdf-reader-skim.html) and [Semantic Reader](https://allenai.org/blog/case-study-iterative-design-for-skimming-support-5563dbe0899e) link skimming to the source. | A first-time reader can tell when the result fails and find the exact sentence. |
| Understand an unfamiliar symbol | [ScholarPhi](https://arxiv.org/abs/2009.14237) brings definitions to a passage. [VS Code Peek](https://code.visualstudio.com/docs/editing/editingevolved) keeps a reference near its use. | Inspect an equation and return without losing a comparison or draft. |
| Keep one paper in two projects | [Zotero collections](https://www.zotero.org/support/collections_and_tags) let a paper appear in several places. | The same mark and comment open from either topic. Removing one membership preserves both. |
| Write in the margin | [Zotero annotations](https://www.zotero.org/support/pdf_reader), [Readwise Reader](https://docs.readwise.io/reader/docs/faqs/highlights-tags-notes) and [LiquidText](https://www.liquidtext.net/features) connect excerpts to notes. | Mark a repeated phrase, resize the page and reopen the correct occurrence. A marker and a text label also convey the selection. |
| Question an answer | [Acrobat citations](https://helpx.adobe.com/knowledge-base/web/user-guide-getting-started/ai-assistant-and-insights/chat-citations.html) offer a path back to the document. | Explain why each sentence supports or qualifies the answer. Preview a transfer and verify exactly what leaves the reader. |
| Resize the discussion | [Apple split views](https://developer.apple.com/design/human-interface-guidelines/split-views) and [WCAG dragging movements](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html) inform the handle. | Key presses, a tap and dragging give equivalent control. The selected passage and unsent text survive. |

These are design references. The [observer worksheet](docs/reader-trial.html) records separate evidence for each product and version.

## Checks before shipping

- Start from an unfamiliar claim. Reach its source, a comparison condition and an exception. Return to the same point after opening a paragraph.
- In Full graph, check both ends of a qualifying arrow. Move across the miniature, follow an offscreen link and open a source. Confirm that returning restores the branch, zoom and scroll position.
- Read the opening screen on a narrow phone. Keep the title and the first figure accessible. Make wide equations reachable with a keyboard.
- Select a nonadjacent sentence by its line. Its number, highlighted passage and explanation must agree. Open **In reading order** to inspect the neighboring transitions. Confirm that changing paragraphs clears old highlights.
- Check a review item against its primary and related sentences. Open a figure and a table, zoom, then return to the passage.
- Interrupt a local reader with a question drafted. Reopen at the saved address and confirm one explicit Send produces one answer. A sign-in error should leave the question and its original passages available.
- Turn an answer into a note. Find it by its comparison, reopen the discussion and follow a source. Confirm the disk notebook works in a fresh browser and a separate host chat.
- Run the offline browser tests with network requests blocked. Check text contrast, accessible control names, target spacing and visible keyboard focus. Inspect screenshots at actual reading size as well as automated results.

## References for contributors

[Frontend Design](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md) informed the editorial type choices. [Impeccable](https://www.skills.sh/pbakaus/impeccable/impeccable) informed the removal of repeated controls and unnecessary framing. [Vercel's Web Interface Guidelines](https://github.com/vercel-labs/web-interface-guidelines/blob/main/command.md) informed the focus, type and overflow checks. [Zotero's PDF reader](https://www.zotero.org/support/pdf_reader) is a reference for keeping an annotation close to its source. [Obsidian’s local storage model](https://help.obsidian.md/data-storage) informed the decision to keep a human-readable Markdown copy beside the structured records.
