# MiniMax Code 的 Open Artifacts 插件

[English](README.md)

让 MiniMax Code 做一份幻灯片，打开浏览器就能改标题、留评论。整份幻灯片保存在本机的一个文件夹里。也可以用这个插件做白板、设计稿、数据看板、电子表格、文档和动画。

## 试一试

```text
/open-artifacts slides 给社区图书馆做三页新读者指南，分别介绍怎么办卡、怎么借书、去哪找活动。
```

MiniMax 会给你一个本地链接。打开后可以直接编辑这三页幻灯片，也可以点“发送给代理”提出修改意见。如果客户端支持会话钩子，在原会话里继续就能收到意见。MiniMax Code 桌面版 3.1.24 会加载便携版的 Skill 和 MCP 工具。在这个版本里，可以让 MiniMax 主动读取页面评论。如果想让评论自动回到桌面版会话，可用 `open-artifacts agents install minimax` 安装原生版。两种版本只需安装一份。

试试在评论里圈出一个标题，请 MiniMax 把它改短。评论会附上标注信息和本地截图路径。如果 MiniMax 读取截图，图片内容也会进入会话。

## 安装

需要 MiniMax Code、能在终端运行的 Node.js 22.18 或更高版本，以及 Open Artifacts 0.28.6 或兼容的更新版本。如果 Open Artifacts Desktop 已经注册了运行时，可以直接装插件。也可以在终端运行一次：

```sh
npm install --global @openartifactsai/cli
open-artifacts daemon restart
```

从社区目录安装 **openartifactsai/open-artifacts**。桌面版也可以手动安装，把插件文件夹连同隐藏文件复制到 `~/.minimax/plugins/open-artifacts`。如果改过 MiniMax 数据目录，就放到新目录的 `plugins/open-artifacts` 下。只保留一份插件，再开一个会话。

在插件目录运行以下命令，可以看到它找到了哪个运行时。插件会遵守你设置的版本范围，从已经注册或安装到共享目录的运行时里选择兼容的最新版本。如果 `runtime` 为空，请先启动兼容的运行时。

```sh
node skills/open-artifacts/scripts/open-artifacts.mjs runtime-path
```

插件使用 Node 内置模块，面向 macOS 和 Windows。创建本地作品无需额外的账号、API 密钥或付费服务。

## 工具和数据

- 插件提供一个 Skill 和三个本地 MCP 工具：`Artifact` 管理作品，`ArtifactData` 操作数据，`ArtifactComments` 读取评论。启动器会从交给运行时的环境变量中移除 MiniMax 凭据。
- 支持钩子的客户端可以在会话开始、用户发消息和回复结束时登记项目或接收页面反馈。插件包含旧版客户端使用的钩子文件和 mcode 0.4 及以上版本使用的内联钩子。MCP 工具使用最近登记的 MiniMax 会话，同时处理多个项目时请留意评论归属。
- 默认通过本机浏览器访问作品。项目已登记时，文件保存在项目的 `artifacts/` 目录里。没有登记项目时，使用 Open Artifacts 配置的存放位置。本地作品索引和会话记录在 `~/.agents/open-artifacts`。返回给 MiniMax 的工具结果和评论会进入对话。
- 启动器本身不联网。手动运行 npm 安装命令会访问配置的 npm 仓库，默认是 `registry.npmjs.org`。如果配置了远程服务器并发布作品，所选文件会发到该服务器。调用模型或加载外部资源时，会访问你选择的服务或网址。

Skill、参考文档和运行时查找逻辑来自 [Open Artifacts 0.28.6](https://github.com/openartifactsai/open-artifacts/releases/tag/v0.28.6)。社区目录版使用本机已安装的运行时。[源码及桌面版集成说明](https://github.com/openartifactsai/open-artifacts/tree/v0.28.6/plugins/minimax)。
