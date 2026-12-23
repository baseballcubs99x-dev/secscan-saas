# SeeScan on Manapool

[Manapool](https://manapool.ai) shows everyone in our pool what each person's
Claude Code agents are working on. It's optional. The rules all our agents
follow are in `CLAUDE.md`, which works without it.

## Before you install

- **It runs code on your computer.** Setup adds a plugin to Claude Code for all
  your projects, and the plugin updates itself. It's a free beta run by one
  person, and nobody outside has audited it.
- **Only chats you add are shared**, from folders you connect. You add a chat by
  typing `/manapool:share`, by starting its title with a tag like `WEB:`, or by
  having your Manapool wizard start it.
- **The pool sees** each agent's status, the names of files it worked on, its
  commits and tests, and the first line of each reply. Manapool says it never
  uploads your code or what's in your files.
- **Every version of a card is kept**, even after you leave the pool.

Full details: https://manapool.ai/help

## Join

Ask Jaden for an invite code. Don't commit it: this repo is public.

You need the Claude Code app or CLI. Open Claude in your project folder, paste
one of these, and replace `YOUR-INVITE-CODE`.

### Windows

```text
Set up Manapool in this folder (what it shares: https://manapool.ai/help).
Run this in PowerShell in the background; it waits for me to sign in:
  $env:MANAPOOL_INVITE='YOUR-INVITE-CODE'; irm https://manapool.ai/install/setup.ps1 | iex
Follow each line it prints that starts with "next:". If it fails, show me the error and stop.
```

### Mac or Linux

```text
Set up Manapool in this folder (what it shares: https://manapool.ai/help).
It needs Node 22+ and the claude command; if either is missing, tell me and stop. Otherwise run this in the background; it waits for me to sign in:
  node -e "fetch('https://manapool.ai/install/join.mjs').then(r=>r.text()).then(t=>import('data:text/javascript,'+encodeURIComponent(t)))" -- connect --invite YOUR-INVITE-CODE
Follow each line it prints that starts with "next:". If it fails, show me the error and stop.
```

## Useful commands

| To | Type |
|---|---|
| Share this chat | `/manapool:share FUNNEL` (or `WEB`, `SCANNER`) |
| Stop sharing it | `/manapool:unshare` |
| See the pool | `/manapool:pool` |
| Take this folder out | `/manapool:leave` |

To stop automatic updates, ask Claude to set `MP_NO_UPDATE=1` on your computer.
