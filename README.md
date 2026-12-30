# Usage counter for Claude Code

![The counter as a badge in the corner of a chat, and as a strip above the message box](docs/preview.png)

See how many tokens you have used in Claude Code, and what they would cost at API prices, in every chat.

- **Session** is the chat you are in, with its subagents.
- **Lifetime** is every Claude Code chat on your computer.

The cost is an estimate from Anthropic's list prices. On a Pro or Max plan, it isn't what you pay.

## Where it shows

| Where | What you see |
| --- | --- |
| Desktop app, one chat open | A small badge in the top left corner of the chat |
| Desktop app, with split view, a side panel or a narrow window | A strip above the message box |
| Terminal | One line of text above the message box, if there is room |

It doesn't show in VS Code or the mobile apps.

## Install

You need [Node.js](https://nodejs.org) 22.13 or newer. The counter has only been tested on Windows 11, but it is made to work on macOS and Linux too.

**In the desktop app:** click **+** next to the message box, then **Plugins**. Choose **Add marketplace**, enter `p10603797-ship-it/usage-counter`, then choose **Add plugin**.

**In a terminal:** type this in Claude Code. Press `y` to add the marketplace, then Enter to install it for all your projects.

```
/plugin install usage-counter --marketplace p10603797-ship-it/usage-counter
```

Then open a new chat. The first count reads every chat saved on your computer, so it can take a while.

## Good to know

- Claude Code deletes terminal chats after 30 days, unless you change that setting. The counter can't include those that were gone before you installed it. From then on it keeps its own total.
- It doesn't count other computers, cloud sessions or chats on claude.ai.
- `≥` before a cost means the total includes a model with no known price, so the real cost is higher.
- The prices are from 30 December 2026. You can change them in `scripts/prices.mjs`.
- Nothing leaves your computer. The totals are in `~/.claude/usage-counter`, which you can delete after you remove the mod.

The art was made with [ForgeGUI](https://forgegui.com).
