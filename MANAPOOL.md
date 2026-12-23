# Join SeeScan on Manapool

You're invited to SeeScan on Manapool: https://manapool.ai/join/MANA-P11K-NGCK

Then open Claude in your project folder and paste one of these.

## Windows

```text
Set up Manapool in this folder (what it shares: https://manapool.ai/help).
Run this in PowerShell in the background; it waits for me to sign in:
  $env:MANAPOOL_INVITE='MANA-P11K-NGCK'; irm https://manapool.ai/install/setup.ps1 | iex
Follow each line it prints that starts with "next:". If it fails, show me the error and stop.
```

## Mac or Linux

```text
Set up Manapool in this folder (what it shares: https://manapool.ai/help).
It needs Node 22+ and the claude command; if either is missing, tell me and stop. Otherwise run this in the background; it waits for me to sign in:
  node -e "fetch('https://manapool.ai/install/join.mjs').then(r=>r.text()).then(t=>import('data:text/javascript,'+encodeURIComponent(t)))" -- connect --invite MANA-P11K-NGCK
Follow each line it prints that starts with "next:". If it fails, show me the error and stop.
```
