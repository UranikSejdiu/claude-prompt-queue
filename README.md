# prompt-queue

A first-in, first-out prompt queue for Claude Code. Line up prompts while Claude is working. They wait above the prompt box and go out one per turn, in order, each sent as if you had typed it.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install prompt-queue --marketplace UranikSejdiu/claude-prompt-queue
```

Answer `y` to add the marketplace, then pick a scope. From a shell:

```
claude plugin install prompt-queue --marketplace UranikSejdiu/claude-prompt-queue
```

In the Claude desktop app, where `/plugin` doesn't run: click **+** next to the prompt box, choose **Plugins**, add the marketplace `UranikSejdiu/claude-prompt-queue`, then add the plugin. A plugin installed from a terminal at the user scope also loads in the desktop app.

## Queuing a prompt

- **Just send it while Claude works.** Any prompt you send during a running turn waits here instead of going into that turn through Claude Code's own queue. It goes out when the turn ends, one per turn. Turn this off with the `holdWhileWorking` setting.
- **The queue shortcut (terminal).** Claude Code's `chat:queueSubmit` action (`ctrl+x enter` by default) sends the prompt to this queue instead of to Claude. To bind it to another combo, add this to `~/.claude/keybindings.json`:

  ```json
  {
    "$schema": "https://www.schemastore.org/claude-code-keybindings.json",
    "bindings": [{ "context": "Chat", "bindings": { "ctrl+q": "chat:queueSubmit" } }]
  }
  ```

  Avoid `ctrl+enter`, which is `chat:sendNow` by default. The desktop app doesn't read `keybindings.json`, and its own hold shortcut isn't passed to plugins, so use the prefix there.
- **The prefix.** Start a prompt with `>>` (you can change it) and it is queued with the prefix removed: `>> now write the tests`. This works everywhere, the desktop app included.
- **`/queue <prompt>`** adds one. `/queue` opens the queue pane, and `/queue clear` empties the queue.

When Claude is idle and nothing is waiting, a queued prompt is sent at once.

## What you see

Waiting prompts are listed above the prompt box, one row each, Codex style: **↪ Steer** sends that prompt into the running reply right away, **🗑** removes it, and **⋯** opens edit, move up and move down. A prompt sent with images shows `[N images]`. Under them a note says when the next one goes. The status line shows `queue: N`. The pane (`/queue`) has the full list, with reorder, pause/resume, send next and clear.

If you stop a turn, or it fails, the queue pauses. Resume it from the band or the pane.

## Settings

Change these in `/config`, or under `pluginConfigs` in your settings.

| Setting | Default | What it does |
| --- | --- | --- |
| `capture` | `both` | What queues a prompt: `key` (the queue shortcut), `prefix`, `both` or `off` (only `/queue` and the pane) |
| `prefix` | `>>` | The prefix that marks a prompt for the queue |
| `holdWhileWorking` | `true` | Queue every prompt sent while Claude works, not just prefixed ones. Off when `capture` is `off` |
| `showBand` | `true` | List waiting prompts above the prompt box. When off, the pane opens at session start instead |

## Develop

```
claude plugin validate .
claude plugin test .
claude --plugin-dir .
```

## License

Free for non-commercial use under the [PolyForm Noncommercial License 1.0.0](LICENSE). Personal, hobby, research, school and non-profit use are all fine. Commercial use, including selling the plugin or bundling it into a paid product, needs written permission from the author.

Versions 0.2.1 and earlier were released under MIT.
