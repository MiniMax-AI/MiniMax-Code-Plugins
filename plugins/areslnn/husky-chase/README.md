# Husky Chase

A pixel-art decoration on the top edge of the prompt box in MiniMax Code Desktop: a husky chases the
Claude Code mascot, bites it, shreds it into orange crumbs, then runs to the far right and howls
"WOLF WOLF". The strip loops every 13 seconds and starts by itself in every new conversation.

## Try it in MiniMax Code Desktop

1. Import the package: in the plugin marketplace choose Create, then under Plugins choose Import from
   Git repository, and paste this folder's link. Or copy this folder to
   `<dataDir>/plugins/husky-chase/` (by default `~/.minimax/plugins/husky-chase/`) and restart
   MiniMax Code Desktop.
2. Open any conversation. The strip appears above the prompt box without any command.
3. Type `/husky` to hide or show the strip in the current conversation.

After previewing this folder with the Desktop `extension preview` action, this example prompt asks
your Agent to install it for every conversation:

```text
把 husky-chase 安装到所有会话
```

Expected result: a small husky and an orange block mascot run along the top edge of the prompt box.
After the shred the crumbs stay on the edge until the husky leaves, then they fade.

## Requirements

- MiniMax Code Desktop with Plugin Extension support. The extension runs in local desktop
  conversations only.

## Data and network

The extension draws one overlay row above the prompt box and registers the `/husky` command. It
reads and writes two per-conversation flags of its own (hidden, faulted). It makes no network
requests (`ctx.http.fetch` is not used), starts no MCP servers or local processes, needs no
credentials, accounts or paid services, and does not read conversation content.
