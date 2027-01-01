# 黑喵工作台 · Nox Desk

[MIT · 代码 / Code](LICENSE) · [品牌与素材 / Brand & media](BRAND-RIGHTS.md)

**English quick start** — A local multi-agent workspace for group conversations, code review and task handoffs. With Node.js 24+, run `npm ci && npm start` from the repository root.

本仓库提供源码。首次使用请按下方源码步骤启动，安装包和本地数据不在仓库中。

在同一个群里，让不同模型讨论、写代码、互相审查。Node.js + TypeScript + 内置 SQLite，前端使用 React、Vite 和 Tailwind CSS。一个本机进程提供界面、API 和 SSE，不需要 Docker、Redis 或单独的数据库服务。

![黑喵工作台在 Windows 上的中文浅色界面](docs/workbench.png)

## 在 Windows 上双击启动

1. 双击 **NoxDesk-Setup.exe**，安装程序会把软件放在 `%LOCALAPPDATA%\Programs\NoxDesk`，并创建桌面和开始菜单快捷方式。不需要选择目录或管理员权限。
2. 双击桌面上的 **黑喵工作台 · Nox Desk**，或按 Win 搜索 `Nox Desk`，即可进入独立窗口。重复启动会唤起已有窗口。
3. **默认简体中文**。点左下角 **EN** 切到英文，点 **中** 切回来。设置里也能切换。月亮和太阳切换深浅色。窗口会记住位置、尺寸、语言和主题。内置演示、预设和操作提示随界面切换，已有对话和自定义内容仍保留原文。
4. 关窗会退出随窗口启动的本地服务。若有任务仍在运行，程序会先询问是否打断。若复用单独启动的同一工作台服务，关窗不影响那个服务。

桌面版使用 Windows 10 / 11 x64、.NET Framework 4.8、[WebView2 运行时](https://developer.microsoft.com/microsoft-edge/webview2/) 和 [Node.js 24 或更高版本](https://nodejs.org/)。复用电脑已有的运行环境，免 npm 安装，无需打开终端或手填网址。详见 [Windows 版使用说明 · English included](desktop/Windows.md)。

### 在「关于」里检查更新

1. 从桌面或开始菜单打开已安装的工作台，进入 **设置 → 关于**，也可以直接点左下角的版权署名。
2. 首次连接线上发布站时，展开 **更新来源**，输入 HTTPS 发布目录或完整的 `NoxDesk-update.json` 地址，点 **保存并检查**。地址保存在当前本地配置中。请使用无登录、无查询参数的公开读取地址，勿填写密钥。
3. 以后点 **检查更新**。发现更高的稳定版本时，界面会显示版本号、更新说明和大小。点 **更新并重启**，应用将下载、验证、覆盖安装并自动重新打开，沿用原有桌面图标。

[查看中文「关于」页](docs/about.png) · [View the English About screen](docs/about-en.png)

下载时可取消。签名、文件大小、SHA-256 校验值或产品版本不匹配时会停止安装。检查和下载只访问更新文件，不会上传会话、密钥或项目文件。程序不在后台定时联网。

如果有 Bot 正在工作、未发送的消息、白板草稿或改到一半的模型设置，请先处理后再更新。使用单独启动的本地服务时，请先退出该服务，再从桌面重新打开工作台。网页模式下无法覆盖 Windows 程序。遇到特别旧的版本时，也可以关闭工作台后双击新的 **NoxDesk-Setup.exe** 完成首次升级。

聊天、Bot、白板、模型连接、密钥和界面偏好独立保存在 `%USERPROFILE%\.litesquad` 或你指定的 `LITESQUAD_DATA_DIR`。安装程序不迁移、不清空这些数据。从 LiteSquad 升级也可直接沿用原来的数据目录。需要备份时请先关闭工作台，再复制完整的数据目录，保留其中的 `local.key`。

## 从源码安装并启动

进入含 `package.json` 的目录。Windows 上如有 .NET SDK，可直接安装依赖、构建并打开桌面应用。

```powershell
npm.cmd ci && npm.cmd run install:win && .\start.cmd
```

其他平台或希望在浏览器里运行的用户可使用下方命令。首次启动按需构建，之后可直接运行 `npm start`。

```sh
npm ci && npm start
```

Windows PowerShell 5.1 请将 `&&` 两侧的命令分行执行。网页模式下打开 [本地工作台](http://127.0.0.1:4417)，按 `Ctrl+C` 停止服务。[start.cmd](start.cmd) 优先打开已安装的桌面版，其次使用本地构建，缺少桌面构建时再准备并打开网页版。

## 一分钟试用

1. 首次打开的「产品脑暴群」带有「演示」标记。它使用四个预设角色的本地示例回复，不调用模型、不读项目文件、不消耗 API 额度。徽章展示 Bot 的目标模型。
2. 发送 `@Milo 请把方案交给下一位接力`，或用 `@所有人` 或 `@everyone` 让全员轮流发言。两种点名写法在中英文界面都可用。生成中点输入框右下的停止键，已收到的内容会保留。
3. 点输入框左下的模式按钮切到「圆桌讨论」，选 1–3 轮。每位成员都能读到前面刚完成的回答。
4. 试双人审核时，点群名，保留 Atlas 和 Byte，按此顺序排列。选「接力审核」，发送 `请检查恢复流程，发现问题请退回`。在演示里，点「返工并复审」即可查看第二版意见。打开右上角「共识白板」查看汇总。
5. 要使用真实模型，先到左下角「设置」配置连接，再点房间名旁的「演示 → 切换到真实模型」，或直接新建房间。新房间默认使用真实连接。建议新建一个干净的工作群，避免把示例记录也作为上下文发送。

## 配置 API

在「设置 → API 连接」选择提供方，填入 API Key 和账号可用的模型名，点「测试连接」，确认后「保存设置」。测试会发送一次短请求，可能产生少量用量。已有密钥留空即可沿用，勾选清除并保存可以移除本地密钥。输入框里的临时值只在保存后生效。

| 连接及官方文档 | API 协议 | 初始模型，可改 | 可选环境变量 |
| --- | --- | --- | --- |
| [OpenAI](https://developers.openai.com/api/docs/guides/streaming-responses) | Responses，支持 GPT 和适用的 Codex 模型 | [`gpt-5.4-mini`](https://developers.openai.com/api/docs/models/gpt-5.4-mini) | `OPENAI_API_KEY` |
| [Anthropic](https://platform.claude.com/docs/en/build-with-claude/streaming) | Messages | [`claude-sonnet-5-6`](https://platform.claude.com/docs/en/models/sonnet-5-6/overview) | `ANTHROPIC_API_KEY` |
| [DeepSeek](https://api-docs.deepseek.com/api/create-chat-completion/) | Chat Completions | [`deepseek-flash`](https://api-docs.deepseek.com/quick_start/pricing/) | `DEEPSEEK_API_KEY` |
| [Google Gemini](https://ai.google.dev/api/generate-content) | streamGenerateContent | [`gemini-3.8-flash`](https://aistudio.google.com/docs/models/gemini-3.8-flash) | `GEMINI_API_KEY` |

- 模型名随账号权限和服务可用性而异。「测试连接」使用当前表单中的模型。原生连接固定官方服务地址。已保存的本地密钥优先于启动进程中的环境变量。
- **自定义反代或本地模型** 选「自定义接口」，输入名称、Base URL、可选密钥和模型名。示例地址为 `http://127.0.0.1:11434/v1`。服务须兼容 OpenAI Chat Completions，程序会补上 `/chat/completions`。支持多个独立连接。仅填写可信地址，修改地址时需要重新输入或清除旧密钥。
- 在「我的 Bots」点加号新建，或点头像编辑。可套用产品经理、架构师、写码主力、挑刺审稿官预设，再改名字、头像、角色、System Prompt 和连接。「指定模型」留空时沿用连接默认值。同一 API 连接可供多位 Bot 使用。

## 本地 CLI 桥接

默认关闭。先在本机安装、登录相应 CLI，并确保它在当前用户的 `PATH` 中。若刚安装过 CLI，请重新打开工作台。开启「设置 → 本地 CLI → 启用本地 CLI 桥接」，点「检测」，再在 Bot 的「模型连接」里选相应 CLI。版本检测不会调用模型，也无法替代登录验证。

| 工具 | 检测命令 | 桥接方式 |
| --- | --- | --- |
| [Codex](https://developers.openai.com/codex/cli/reference) | `codex --version` | `codex exec --json`，读取原生事件，按阶段选择 read-only 或 workspace-write |
| [Claude Code](https://code.claude.com/docs/en/cli-reference) | `claude --version` | 非交互 stream-json，按阶段限制读取与编辑工具 |
| [Gemini CLI](https://geminicli.com/docs/cli/headless/) | `gemini --version` | 非交互 stream-json，按阶段切换工具策略和审批模式 |

CLI 通过 UTF-8 标准输入接收任务，不拼接聊天内容到 Shell 命令。每次新开独立进程，群上下文由本地数据库提供，不读取其他桌面会话。服务只把助手正文送回群聊，具体增量粒度取决于 CLI 的原生输出，部分 Codex 版本按完整消息返回。CLI 继续使用本机的登录和额度。关闭桥接会停止包含 CLI 的活跃任务。

未授权时使用私有临时空目录，并限制文件工具。此时 Codex 不载入用户级配置。Gemini 若提示项目不受信任，请在目标项目内先运行 `gemini`，核实项目并完成工具自身的信任流程。不同 CLI 版本对权限参数的支持可能不同。本机验证过 Codex CLI 0.179.0、Claude Code 2.1.355、Gemini CLI 0.42.0。

## 在群里协作

| 模式 | 发言规则 |
| --- | --- |
| 自由点名 | 只触发被 `@` 的成员。没点名的消息仅记入历史。Bot 可以点名下一位。默认最多追加 3 轮，可在模式菜单调为 0–9 轮。同一轮去重，忽略代码块、行内代码和邮箱里的点名。 |
| 圆桌讨论 | 按群成员顺序逐位发言，重复 1–3 轮。正文里的点名不会额外增加任务。 |
| 接力审核 | 三人及以上按顺序由首位规划、中间成员执行、末位复审。双人默认按“甲规划 → 乙执行 → 甲复审”运行，也可以在「顺序」关闭首位复审，改为“甲执行 → 乙复审”。单人执行并自检。 |

![双人接力与共识白板](docs/review.png)

**推荐组合**　给 Atlas 选 DeepSeek API，给 Byte 选本机 Codex，给 Echo 选 Claude API。点群名勾选三人，拖成 Atlas → Byte → Echo，切到接力审核。可用上下箭头微调顺序。执行前请明确任务边界和验收方式。

- 每条接力记录绑定本群的任务号和修订号。执行者获取目标与交付条件，复审者读取执行结果、允许查看的文件增量和验证说明。规划与复审的 CLI 使用只读设置。程序不会自行执行 Git 提交或推送。
- 最后一位给出通过、需修改或待核实的结论。缺失明确结论、核对范围不完整时不会自动认定通过。复审期间文件变化会使结果失效。最新一条通过的文件审核会在重新打开房间或窗口重新获得焦点时核对，也能点「核对版本」。这是有范围的文件核对，不能代替测试或人工验收。
- 「需修改」可点「返工并复审」。只交回上一位执行者和原审查员，每次需要手动触发，最多两次。新的用户任务开始后请针对新任务重新发起审核。失败或打断会停止后续接力。
- 单条 Bot 回复重试只重做该条，使用其之前的对话。重发用户消息按当前模式重新排队。删除单条记录不会扣减累计消耗。点击顶部 Token 数查看分模型的输入和输出，优先采用接口报告，缺失时按字符估算。演示数据单独标注。

### 白板、文件与目录权限

「共识白板」默认收起。可点铅笔编辑 Markdown、直接勾选待办、把任一消息摘录进去，或一键导出 `.md`。Bot 可以追加共识，接力结束后自动汇总。编辑期间出现并发写入时，可先合并再保存。输入框回形针会把选中的 UTF-8 文本随消息发送并写入聊天记录。

1. 在非演示房间打开「共识白板 → 共享工作目录」。Windows 版可以点文件夹图标选择目录，网页版填写本机项目绝对路径。选好后单独开启本群读写。只保存路径时不会读取目录。请使用专门的可信项目文件夹。
2. API Bot 自动附带的文件内容仅来自你勾选的文本文件，最多 8 个，单个最多 48 KB，合计最多 96 KB。隐藏文件、部分敏感文件名、链接和目录外路径会被排除。不要依赖文件名过滤来保护秘密。
3. 已授权的 CLI 可以在该目录内工作。启用目录后，自由点名和圆桌模式下的 CLI 也可能编辑文件。实际隔离由本机工具和系统权限决定。聊天与白板由全群共享，CLI 在回复里引用的代码也会进入后续模型上下文。请勿把密钥、个人信息或不允许发给模型的内容放入共享范围。
4. 接力期间，纯 API 群只核对勾选文件。含 CLI 的群会在授权目录中对比受支持的小型文本文件，范围最多 320 个、约 4 MB，受目录遍历和文件类型限制。差异按变动区间节选，不写 Git 索引或补丁文件。未共享给 API 审核者的变化只提供数量提示。快照仅在任务内存中使用，SQLite 保存状态、版本标记及简短变更清单。
5. 关闭授权会清空文件选择，不删除项目文件。已经发送的历史、已经完成的写入不会自动撤销。多个含 CLI 的群不能同时占用重叠的工作目录。

### 快捷操作与本地数据

- `Enter` 发送，`Shift + Enter` 换行。输入 `@` 后用上下键选择，`Tab` 或回车补全，`Esc` 收起。生成中可点顶部状态、任务条或输入框停止键打断整个队列。
- 点右上角「… → 开启新上下文」保留旧记录，用分隔线划分新会话。「清空聊天记录」会清除本群历史与用量。两者都会保留白板。如需完全从空白开始，可直接新建房间。
- 默认数据位置为 `~/.litesquad/`，Windows 下为 `%USERPROFILE%\.litesquad\`。`litesquad.sqlite` 存储群、Bot、消息、白板、配置和用量。API Key 使用本机 `local.key` 加密保存，前端只接收配置状态。数据库正文未加密，能同时取得数据库和密钥文件的人可以恢复密钥。备份前先停止服务，妥善保存整个目录。
- 仅监听 `127.0.0.1`。默认端口 `4417` 被其他应用占用时，桌面版自动改用可用端口。可通过环境变量 `LITESQUAD_PORT` 固定端口，`LITESQUAD_DATA_DIR` 修改数据目录。同一目录只允许一个运行实例。要另开独立实例，需同时更换端口和数据目录。真实模型请求由所选 API 或 CLI 处理。
- Windows 桌面版将窗口偏好保存到数据目录的 `window.json`，独立的浏览器配置存在 `WebView2` 子目录。可移除程序目录与两处快捷方式来卸载，数据不受影响。不要把这个数据目录放进项目、源码包或对外分享的压缩包。
- 对话按 100 条分页，单次调用最多参考最近 120 条记录、约 48,000 个对话字符和白板末尾 12,000 字符。单条消息和附件合计不超过 32,000 字符。API 单次发言超时 3 分钟，CLI 10 分钟。

## 开发与验证

```sh
npm ci
npm run dev
```

开发模式同样只占用一个本地端口，使用 Vite 热更新。请先停止同端口的生产服务。

```sh
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

`npm run check` 依次执行完整 TypeScript 检查、Node 测试和前后端构建。Playwright 使用构建后的页面，独立启动临时数据库，覆盖桌面与触屏布局、消息重试、暂停、房间隔离、接力复审、白板导出与目录授权。自动化测试使用本地协议服务和 CLI 测试替身，无需真实模型密钥。

### Windows 构建与实机测试

使用 Windows x64 和 .NET SDK 8 或更高版本。首次构建通过 NuGet 还原锁定的 WebView2 SDK 及 .NET Framework 引用。普通用户无需安装 SDK。

```powershell
npm.cmd run build:win
npm.cmd run test:win
```

`npm run build:win` 先在 `desktop/publish` 生成程序文件，再生成安装包、签名清单和源码包。再次构建会覆盖同名文件。打包过程会验证全新安装、重复安装、降级保护、文件占用时的回滚、旧资源清理和数据保留，并校验更新签名、地址格式、版本排序、下载取消和文件损坏处理。单独构建不会修改已安装的工作台。

在当前电脑上更新可使用 `npm run install:win`，它会先构建和测试，再静默覆盖固定目录，同时登记本项目的 `release` 目录作为本机更新来源。已配置的 HTTPS 地址始终优先。也可直接运行 `NoxDesk-Setup.exe --quiet`，返回码 `0` 表示成功，`2` 表示工作台仍在运行，`1` 表示错误。静默模式不会自动打开工作台。

### 发布新版给已有桌面端

1. 提高 `package.json`、`package-lock.json` 根包、`shared/brand.ts`、`desktop/NoxDesk.csproj` 和 `desktop/app.manifest` 的版本号，更新 `package.json` 中的 `releaseNotes.zh` 与 `releaseNotes.en`。只发布三段数字的稳定版本。
2. 在原发布 Windows 账户运行 `npm run check` 与 `npm run build:win`。首次构建会在当前用户的 Windows CNG 密钥存储中创建签名密钥 `NOX.NoxDesk.Release.v1`。桌面程序只内置验签公钥。不要删除原密钥，换机重新生成的签名不会被已有客户端接受。若原密钥丢失，需手动部署可信的新安装包来更换公钥。
3. 将 `release/NoxDesk-Setup.exe` 和 `release/NoxDesk-update.json` 放在同一 HTTPS 目录。先更新 EXE，再更新 JSON，建议让服务器对清单禁用缓存。保留文件名，返回原始文件，避免返回登录页或预览页。`release/NoxDesk-source.zip` 仅供本地留存，更新不依赖它。

例如将两个文件放在 `https://updates.example.org/desk/`，客户端填写这个目录或 `https://updates.example.org/desk/NoxDesk-update.json` 均可。示例地址不提供实际下载。发布只涉及这两个文件，不需要上传数据目录或签名私钥。

完成构建后可用下方命令单独复测 HTTPS 下载。测试仅在回环地址使用一次性证书和临时端口，验证签名、跳转、文件损坏和地址不可用等情况。测试进程退出时释放证书，不向系统信任库添加证书。

```powershell
powershell.exe -NoProfile -NonInteractive -File tests/update-https.ps1
```

实机测试用临时数据目录打开两次真实桌面窗口，检查单实例、语言和主题、原生目录选择对话框、流式回复、重开后记录、进行中退出确认和服务退出。仅测试进程启用临时的回环调试端口，正常启动不打开调试端口。

![Nox Desk 英文深色界面](docs/english.png)

## 实现参考

- [XN-agent-link](https://github.com/xiangningzz/XN-agent-link) 的本机定向交接、回执和交付版本核验。黑喵工作台用 SQLite 的群、消息和修订号关联每一步。
- [antigravity-codex-worker](https://github.com/lbc9168/antigravity-codex-worker) 的规划与执行分离、标准输入传递任务、执行前后增量核对与有限返工。这里使用内存快照，非 Git 目录也可用。

两个项目都以 MIT 许可发布。黑喵工作台独立实现上述机制，不要求安装这两个项目、Antigravity、Python 或 MCP 服务。

## 品牌与素材

点击侧栏底部的「© 2026–2027 NOX」或打开「设置 → 关于」，可以查看当前版本和完整声明。英文界面同时保留中文原文。

黑猫、紫色耳机和薄荷色眼睛来自用户提供的个人 IP。`branding` 保留原图及其衍生的透明头像，`scripts/icons.ps1` 生成 Windows 多尺寸图标和前端图片。个人形象的使用与再分发需获得权利人许可。四位 Bot 使用项目内绘制的 SVG 像素头像。

界面字体采用 [Manrope](docs/licenses/Manrope.txt)，图标来自 Lucide 和 [Lobe Icons](docs/licenses/LobeIcons.txt)。前端依赖许可见 `dist/web/licenses.md`，桌面包的 `licenses` 子目录包含 WebView2 授权与相关声明。

## NOX 个人品牌与版权声明

© 2026–2027 NOX 原创出品，归属 NOX 个人品牌系列作品，未经授权禁止冒用名义二次打包或商业分发。


以上品牌声明仅适用于品牌和相关素材；原创代码可依 [MIT](LICENSE) 用于商业项目。详见[授权范围](BRAND-RIGHTS.md)。
