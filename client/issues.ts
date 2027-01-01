// Translate application errors, including older messages saved in SQLite. Never alter provider output.
const issues: Record<string, string> = {
  '模型返回的数据块过大。': 'The model returned too much data in one event.',
  '模型没有返回数据。': 'The model returned no data.',
  '模型输出不完整，已保留收到的部分内容。请缩短任务或调整模型后重试。':
    'Output was cut short. The partial response was kept. Try a shorter task or another model.',
  '模型返回错误。': 'The model reported an error.',
  'Gemini 未接受此请求，请调整内容。': 'Gemini declined this request. Try adjusting the content.',
  '无法解析模型推送的 JSON 数据。': 'Could not read the JSON event stream.',
  '模型未返回可显示的文本，请检查模型名称和接口类型。':
    'No visible text was returned. Check the model ID and endpoint.',
  '连接提前关闭，已保留收到的部分内容。': 'The connection closed early. Partial output was kept.',
  'CLI 模型名格式不正确。': 'Invalid CLI model name.',
  'CLI 模型名称格式不正确。': 'Invalid CLI model name.',
  'Gemini 暂未信任该项目。请先在目标目录运行 gemini，确认目录可信后再重试。':
    'Gemini has not trusted this project. Run gemini in the project folder and review its trust settings first.',
  '没有读取到 CLI 版本。': 'Could not read the CLI version.',
  '请求超时，请检查网络或稍后重试。': 'Request timed out. Check the network or try again later.',
  已打断: 'Stopped',
  '请求失败，请检查模型配置和网络。': 'Request failed. Check model settings and connectivity.',
  '仅可由本地工作台执行操作。': 'This action requires the local workspace.',
  '请求过大。': 'Request too large.',
  '正在关闭服务。': 'The local service is shutting down.',
  '资源不存在。': 'Resource not found.',
  '该房间不存在。': 'Room not found.',
  '接口不存在。': 'Endpoint not found.',
  '白板有新内容，请先合并最新版本。': 'The board changed. Merge the latest version first.',
  '白板最多支持 96,000 个字符。': 'The board can contain up to 96,000 characters.',
  '本地演示不会访问目录，请先切换到真实模型。': 'Switch to live models to grant folder access.',
  '找不到这条消息。': 'Message not found.',
  '找不到此 Bot。': 'Bot not found.',
  '请先开启本地 CLI 桥接。': 'Enable the local CLI bridge first.',
  '不支持的 CLI。': 'Unsupported CLI.',
  '内置模型连接不可删除。': 'Built-in connections cannot be removed.',
  '请先将引用此连接的 Bot 切换到其他模型。': 'Reassign the bots that use this connection before deleting it.',
  '本群还在发言中，请先打断。': 'This room is busy. Stop the current run first.',
  '本地 CLI 桥接已关闭，请先在设置中启用。': 'The local CLI bridge is off. Enable it in Settings.',
  '找不到此 Bot 的模型连接，请重新设置。': 'No connection found for this bot. Select another connection.',
  '当前没有可返工的复审意见。': 'No review is waiting for changes.',
  '群聊已有新的上下文，请重新发起接力。': 'The context has changed. Start a new review.',
  '没有对应的执行记录。': 'No corresponding work record.',
  '原任务或成员已变化，请重新发起接力。': 'The task or team has changed. Start a new review.',
  '原 Bot 已不在群里，无法重试。': 'Add the original bot back to this room to retry.',
  '另一个群聊正在使用同一工作目录。请等它结束后再发起本轮任务。':
    'Another room is using this folder. Wait for that run to finish.',
  '请输入消息。': 'Enter a message.',
  '请先添加群聊成员。': 'Add a bot to this room first.',
  '白板已满，请先导出整理。原文保留在群聊里。':
    'Board full. Export it to free space. The original message stays in this room.',
  '回复太长，已停止本次生成。': 'Reply stopped at the output limit.',
  '本次未得到有效回复。': 'No usable reply was returned.',
  'Bot 名称仅限文字、数字、短横线和下划线。不能使用“我”、“所有人”或“everyone”。':
    'Use letters, digits, hyphens or underscores. Everyone and the self label are reserved.',
  '已存在同名 Bot，请换一个名称。': 'This bot name is taken. Choose another name.',
  '请选择头像。': 'Select an avatar.',
  '请选择有效的模型连接。': 'Select a valid model connection.',
  '请选择协作模式。': 'Choose a collaboration mode.',
  '找不到此模型连接。': 'Connection not found.',
  'API Key 不应含有空格或换行。': 'API keys cannot contain whitespace.',
  'Base URL 不是有效网址。': 'Enter a valid base URL.',
  'Base URL 仅支持不含密钥、查询参数和片段的 HTTP(S) 地址。':
    'Use an HTTP(S) base URL without credentials, queries or fragments.',
  '地址已更改，请重新输入密钥，或勾选清除原密钥。':
    'Endpoint changed. Re-enter the key or select Remove saved key.',
  '请填写本机的绝对目录路径。': 'Enter the full path to a local folder.',
  '请选择一个文件夹。': 'Choose a folder.',
  '无法访问此目录，请检查路径及权限。': 'Cannot access this folder. Check the path and permissions.',
  '请单独指定项目子目录，避免共享整个磁盘或主目录。':
    'Choose a project subfolder, not the entire drive or home folder.',
  '请勿共享黑喵工作台的数据目录或其父目录。':
    'Choose a folder outside the Nox Desk data directory and its parents.',
  '请先开启本群工作目录读写权限。': 'Grant folder access to this room first.',
  '目录指向已变化，请重新授权。': 'Folder target changed. Grant access again.',
  '文件名不受支持。': 'Unsupported file name.',
  '不能共享链接或目录外文件。': 'Links and files outside the shared folder are excluded.',
  '单个文件最多 48 KB。': 'Each file must be 48 KB or smaller.',
  '请选择 48 KB 以内的纯文本文件。': 'Choose a plain text file up to 48 KB.',
  '选择的文件过多。': 'Too many files selected.',
  '文件过大，单个最多 48 KB，合计最多 96 KB。': 'Limit each file to 48 KB and the selection to 96 KB.',
}
const fields: Record<string, string> = {
  'Bot 名称': 'a bot name',
  角色: 'a role',
  房间名称: 'a room name',
  连接名称: 'a connection name',
  模型名称: 'a model ID',
  目录路径: 'a folder path',
  消息: 'a message',
  连接: 'a connection',
}
export function localIssue(message: string, en: boolean) {
  if (!en || !/[\u4e00-\u9fff]/.test(message)) return message
  if (Object.hasOwn(issues, message)) return issues[message]!
  return message
    .replace(/^请先在设置中填写 (.+) 的 API Key。$/, 'Add an API key for $1 in Settings.')
    .replace(
      /^无法连接 (.+)，请检查地址、代理或网络。/,
      'Cannot connect to $1. Check the endpoint, network or proxy. ',
    )
    .replace(
      /^找不到 (\w+)，请安装 (.+) 并确认它在 PATH 中。$/,
      '$1 was not found. Install $2 and add it to PATH.',
    )
    .replace(
      /^(\w+) 启动失败，请检查安装与权限。$/,
      '$1 could not start. Check installation and permissions.',
    )
    .replace(
      /^(\w+) 未返回文本，请检查 CLI 版本和登录状态。$/,
      '$1 returned no text. Check the CLI version and sign-in.',
    )
    .replace(/^(\w+) 调用失败：/, '$1 failed. ')
    .replace(/^请填写(.+)。$/, (_, key: string) => 'Enter ' + (fields[key] || key) + '.')
    .replace(/^(.+)最多 (\d+) 个字符。$/, 'Enter up to $2 characters.')
    .replace(/^(.+)格式不正确。$/, 'Invalid format.')
    .replace(/^每个群最多可选 (\d+) 位已有 Bot。$/, 'Select up to $1 bots.')
    .replace(/^共享文件「(.+)」不可读，请重新选择。$/, 'Cannot read $1. Select a different file.')
    .replace(/(HTTP \d+) ，?/, '$1 ')
    .replace(/(HTTP \d+)，/, '$1 · ')
    .replace('密钥无效', 'Invalid API key')
    .replace('额度不足或请求过于频繁', 'Quota or rate limit exceeded')
    .replace('请在终端检查登录状态。', 'Check sign-in in your terminal.')
    .replace('命令执行失败', 'Command failed')
    .replace('请求失败', 'Request failed')
}
