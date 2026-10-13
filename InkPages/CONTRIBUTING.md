# 参与开发

InkPages 是原生 HTML、CSS、JavaScript 工具，无第三方 npm 依赖。

1. Fork 仓库，克隆到本机，进入 `InkPages`。
2. 运行 `npm start`，打开 `http://localhost:4174`。
3. 在 `src/` 修改程序或样式；修改后刷新页面查看效果。
4. 运行 `npm test`，确认失败数量为 0。
5. 提交 Pull Request，说明问题、修改后的行为和验证方法。涉及界面时附上截图。

代码分工：

- `app.js`：界面事件与项目生命周期。
- `layout.js` / `render.js`：分页计算与 Canvas 绘制。
- `documentStore.js`：完整作品校验、暂存、保存和恢复。
- `editorActions.js` / `editorHistory.js` / `editorViewport.js`：编辑动作、历史和选区。
- `zip.js`：PNG 与 ZIP 导出。
- `appearance.js` / `styles.css`：深浅模式与响应式界面。
- `server.mjs`：仅供本机使用的静态文件服务。

修复逻辑问题时，增加能复现问题的测试。调整 UI 后请检查浅色、深色、手机宽度、长文以及插图，确认输入不会丢失光标或滚动位置。

请勿提交 `.env`、密钥、Cookie、个人文章、项目备份或调试日志。反馈问题时可以使用一小段虚构内容说明复现步骤。
