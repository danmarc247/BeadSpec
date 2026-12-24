# Dependency Graph

The dependency graph shows what has to be done before an issue, and what can start once it is closed.

![An issue in the middle, the issue it needs on the left and the issues that wait for it on the right](../../public/screenshots/dependency-graph.webp)

## Opening the graph

Open an issue and choose the **Dependencies** tab. An issue without any links says so.

## Reading the graph

Read it from left to right. One sentence above the graph sums it up, for example "Nothing stands in its way. Two items can start when it is closed."

| Column | What it holds |
|---|---|
| **Needed first** | Issues that have to be closed before this one |
| **This item** | The issue you opened, with an outline |
| **Can start after it** | Issues that wait for this one |

Every card shows its state as text and as a sign. Amber is used only for an issue that is marked as blocked although no open issue blocks it, because a person has to check it.

Parent and related issues do not block anything. They are named above the graph and listed in the list view.

## Moving around

- **Click** a card to open that issue. `Backspace` goes back.
- The button that appears on a card opens the issue in a new tab.
- **+2** on a card shows two more issues behind it. **−** hides them again.
- **Drag** or scroll to move the graph, pinch or use the buttons below it to zoom. **Show everything** fits the whole graph.
- A small overview appears below the graph when it does not fit.

Every action also works with the keyboard: `Tab` moves from card to card, `Enter` opens one.

## The list

**Show as list** shows the same issues as text, in the same order. Your choice is saved. Until you choose, the list is used in a narrow or low pane and for more than 50 issues.
