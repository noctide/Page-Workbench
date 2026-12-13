# v1.0.0

- Adopt Page Workbench as the display name and use page-workbench as the package and primary CLI name, with the previous CLI retained as an alias.
- Split Studio into separate styles and JavaScript modules and fix preview URL resolution in the DeepSeek Harness sidebar.
- Combine feedback navigation and management, clarify element labels, and show a dedicated empty state for projects without HTML.
- Open the selected HTML from the DeepSeek Harness document preview and restore text or movement changes individually in feedback management.

# v0.3.1-preview.1

- Clarify ProtoBridge migration and compatibility steps for OpenCode and standalone projects.
- Add a restrained README hero image based on the real Studio toolbar and publish the pinned preview install commands.
- Correct stale ZCode manifest references and verification counts.

# v0.3.0

- 默认草稿按可信项目根目录隔离，保留显式存储键；旧共享草稿不自动导入或删除。
- DSH 及时清理失效会话页面并传递取消信号；跨页面重试只忽略临时路由字段，保留首次反馈文件。
- 新增移动模式（M）：拖动、触屏、方向键微调、输入 X/Y 偏移和选择父元素，支持草稿恢复、撤销及按元素/页面还原。
- 反馈包新增可选 moves 数组，导入导出、发送、Host 通知和回灌报告保留移动意图；布局由 Agent 核对源码后处理。
- 移动预览保留原有 transform/translate 和过渡样式，支持父层缩放；新增移动交互与存储失败回归。
- 移动操作新增 Shift 拖动锁定预览方向、Alt 点击选择容器内子元素及四向微调按钮；小窗口面板随工具栏换行定位并支持内部滚动。
- 项目更名为 agent-html-collab，界面名称为 Agent HTML Collab。
- OpenCode V2 提供 /agent-html-collab 与 /agent-html-collab-close，安装时迁移旧 ProtoBridge 插件登记。
- 统一扫描和 CLI 参数解析，自动扫描排除子仓库与工具运行页面。
- 修复外部反馈包在报告目录不存在时无法生成报告的问题。
- 共用 Host 移回通用包；通知开关移除重复文案。
- 保留 proto.config.json、PROTOBRIDGE_HOST/PROTOBRIDGE_WAKE 及旧浏览器存储键作为兼容格式。

# v0.2.0（待真实客户端 GUI 验证）

- 移除全局目标和最近会话兜底，按页面实例捕获所属对话。
- DSH：新增 bundle、对话启动按钮、认证 Host 路由和会话控制器投递。
- ZCode：新增原生插件 manifest、会话隔离 stdio MCP，反馈返回当前等待工具。无等待工具时不承诺主动唤醒空闲模型。
- 通知失败保留反馈，重试去重，页面关闭失效。
- 提供 TGZ、ZIP、SHA256 与发布工作流模板（尚未启用）。

9 项协议/集成测试通过；真实客户端安装和 UI 联动仍需验证。旧版全局自动监听已停用。
