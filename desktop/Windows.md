# 黑喵工作台 · Nox Desk

Windows 10 / 11 x64。双击 **NoxDesk-Setup.exe** 安装，之后从桌面或开始菜单打开 **黑喵工作台 · Nox Desk**。无需手动打开网页或运行 npm。快捷方式丢失时，可在安装目录双击 **Create shortcuts.cmd** 恢复。

**更新**　打开「设置 → 关于」，点击「检查更新」。第一次使用线上更新时，展开「更新来源」，填写 HTTPS 发布目录或 `NoxDesk-update.json` 完整地址，点击「保存并检查」。之后发现新版只需点「更新并重启」，工作台会自动下载、校验并覆盖 `%LOCALAPPDATA%\Programs\NoxDesk`，重新打开后沿用聊天和配置。

下载期间可以取消。还有 Bot 正在工作时请等待任务完成。请先处理未发送的消息、未保存的白板或模型设置。如果使用独立启动的旧服务，请关闭服务后重开桌面版。安装包没有通过校验时会停止更新。离线时仍可关窗后双击可信的新版安装包。

使用系统 WebView2、.NET Framework 4.8 和 Node.js 24 或更高版本。若缺少运行环境，请从 [Microsoft WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) 或 [Node.js](https://nodejs.org/) 获取。无需 Docker、管理员权限或单独的数据库服务。

- 左下角 **EN** 切换英文，**中** 切换回简体中文。旁边的月亮和太阳按钮切换主题。重启后保留设置。
- 首个群使用本地演示回复。可先试试 `@所有人 讨论一下新方案`，再打开设置配置 API 或本机 CLI。真实模型按你的账号计费。
- 「共识白板 → 共享工作目录」可以选择文件夹。开启权限后，CLI Bot 可能修改该项目。API Bot 只自动附带勾选的文件。请只使用可信项目，不要共享密钥。
- 窗口关闭时，随窗口启动的本地服务一起退出。若仍有任务，会询问是否打断。独立终端启动的服务不随窗口退出。
- 数据沿用 `%USERPROFILE%\.litesquad`。关闭应用后再备份整个目录，聊天记录、白板和本地密钥都在这里。要移除程序，请关闭窗口并移除程序文件夹与快捷方式，保留数据目录。
- 已有其他进程占用默认端口时，桌面版可自动选择可用端口。若单独设置了 `LITESQUAD_PORT`，则使用指定端口。`LITESQUAD_DATA_DIR` 可指定独立数据目录。

## English

Double-click **NoxDesk-Setup.exe**, then open **Nox Desk** from the desktop or Start menu. Open **Settings → About → Check for updates**. To connect a release site, open **Update source**, enter the HTTPS folder or manifest URL once and click **Save and check**. Use **Update and restart** to download, verify and update the same folder at `%LOCALAPPDATA%\Programs\NoxDesk`. Chats, keys and preferences stay in place. Finish ongoing tasks and save your edits first. Windows x64, Node.js 24+, .NET Framework 4.8 and Microsoft Edge WebView2 Runtime are required.

Click **EN** at the bottom left. Try `@everyone` in the demo room, then configure an API or CLI in Settings and create a live room. Folder access is off by default. Enable it only for trusted projects. The app keeps your room history in `%USERPROFILE%\.litesquad`. Closing the app stops only the service it started.

## NOX 个人品牌与版权声明

© 2026–2027 NOX 原创出品，归属 NOX 个人品牌系列作品，未经授权禁止冒用名义二次打包或商业分发。
