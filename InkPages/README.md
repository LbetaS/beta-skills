# InkPages · 图文排版工作台

把长文排成可以直接发布的 **3:4 图文卡片**。在左侧写正文，中间查看分页，右侧调整样式；手机上通过「正文 / 画布 / 样式」切换。

这是 2.0 开源版，包含新版工作台、浅色 / 深色模式和有明确边框的正文输入区。所有字体、图标和程序都在项目内，启动后断网也能使用。不需要账号、数据库或 API Key，也不需要安装 npm 依赖或构建。

![InkPages 2.0 工作台预览](./docs/preview.png)

## 功能

- 自动分页、手动换页、页面缩略图与预览缩放。
- 六套配色；调整字体、字号、行距、段落间距和页边距。
- 标题、作者、日期、头像和页码设置。
- 加粗、小标题、列表、强调引用、代码、图片和快捷键。
- 编辑时撤销 / 重做，正文、样式和图片一起自动保存。
- 导入 TXT、Markdown；用 JSON 项目备份迁移完整作品。
- 导出当前卡片或全部卡片；全部卡片打包为一个 ZIP。
- 两档高清尺寸：1080 × 1440、1440 × 1920，均为 3:4。
- 默认深色模式，可切换浅色，浏览器记住选择。

## 下载后运行

Windows、macOS、Linux 使用同一份代码。需要 **Node.js 18 或更高版本**和现代浏览器。可以安装 [Node.js 官方网站](https://nodejs.org/)提供的 LTS 版本；浏览器可使用 Chrome、Edge、Firefox 或 Safari。

### 1. 下载代码

在 [仓库首页](https://github.com/LbetaS/beta-skills)点击 **Code → Download ZIP**，解压后进入 `beta-skills-main/InkPages` 文件夹。

如果电脑已经安装 Git，也可以运行：

```bash
git clone https://github.com/LbetaS/beta-skills.git
cd beta-skills/InkPages
```

**成功标志：** 文件夹里能看到 `index.html`、`server.mjs` 和 `package.json`。

### 2. 启动工具

在 `InkPages` 文件夹打开终端，运行：

```bash
npm start
```

也可以直接运行 `node server.mjs`，两种方式效果相同。无需先运行 `npm install`。

**成功标志：** 终端显示 `http://localhost:4174`。使用期间保留这个终端，结束时按 `Ctrl+C` 停止。

### 3. 打开浏览器

访问 **http://localhost:4174**。

**成功标志：** 能看到「我的图文」「画布预览」「设计面板」，中间显示 3:4 卡片；在正文框里输入文字，预览会更新。

请通过这个本地网址使用；不要直接双击 `index.html`，浏览器会限制本地文件中的 JavaScript 模块。

## 做出第一组卡片

1. 修改作品标题，在有边框的正文框中输入或粘贴文章。
2. 在设计面板选择配色，调整字号、间距和作者信息。
3. 使用正文工具栏插入图片、强调引用或换页；在中间检查各页。
4. 点击「导出图片」，选择当前卡片 PNG 或全部卡片 ZIP。

**成功标志：** 顶部显示「草稿已保存」；下载的 PNG 为 3:4，ZIP 解压后包含每张卡片。

支持的正文标记：

````markdown
# 小标题

普通正文和 **加粗文字**。

• 列表内容

> 想让读者记住的一句话。

```js
console.log('代码模块');
```

[[换页]]

下一张卡片的内容。
````

也可以直接使用工具栏按钮，无需手写这些标记。

## 换电脑，继续编辑

1. 在原电脑点击顶部「项目备份」，下载 JSON 文件。
2. 把 JSON 文件带到新电脑，在新电脑下载并启动 InkPages。
3. 点击「导入文件」，选择这份 JSON；替换当前作品前，可先备份当前作品。

**成功标志：** 正文、配色、字号、插图和头像一起恢复；预览能重新生成。

自动保存只属于当前电脑、当前浏览器、当前网址，**不会自动跨电脑同步**。在线版本的作品也需要先用「项目备份」导出，再导入本地版本。TXT / Markdown 只能迁移正文，完整作品请使用 JSON。

每张图片上限 15 MB；最多 100 张插图；正文最多 10 万字符；JSON 项目总大小最多 50 MB。图片和头像的编码数据最多 49 MB，给正文和样式留出空间。

全部卡片 ZIP 一次最多导出 200 张；更多时请拆分作品。

## 隐私与草稿

- 文章、插图和头像在浏览器内处理，不上传到 GitHub 或其他服务器。
- 完整草稿保存在浏览器 IndexedDB，部分环境会使用 localStorage 作为后备。
- 深浅模式偏好保存在 localStorage。
- 清除网站数据、使用无痕模式或更换端口可能导致看不到原草稿。重要作品请定期备份。
- 本地服务器只监听 `127.0.0.1`，默认不会把工具开放给局域网。
- 遇到损坏的草稿会暂停自动覆盖，并提供原数据备份；按页面提示处理。

1.x 用户建议先保存正文与原始插图，再更新到 2.0。新版固定使用 3:4 卡片，已替换旧版任意画布尺寸和逐张下载流程。

## 常见问题

**提示找不到 node / npm：** 安装 Node.js 后关闭并重新打开终端，再运行 `node --version`；出现 `v18` 或更高版本号即成功。

**端口已被占用：** 先确认是否已经打开了一个 InkPages 终端；或者使用其他端口。Windows PowerShell：

```powershell
$env:PORT=8080
npm start
```

macOS / Linux：

```bash
PORT=8080 npm start
```

随后访问 `http://localhost:8080`。同一作品请尽量使用固定端口，浏览器按网址分别保存草稿。

**换电脑后没有草稿：** 这是正常的本地存储行为，按上面的迁移步骤导入 JSON 项目备份。

**字很多、预览变慢：** 工具会自动分页，长文和大图会占用浏览器内存；可先压缩图片，或拆成多个作品。

## 测试与贡献

```bash
npm test
```

**成功标志：** 测试摘要中失败数量为 `0`。测试覆盖分页、选区和撤销、保存与恢复、项目校验、ZIP 导出及本地服务器。

欢迎通过 [Issues](https://github.com/LbetaS/beta-skills/issues)反馈问题或提交 Pull Request。开发说明见 [CONTRIBUTING.md](./CONTRIBUTING.md)，版本变化见 [CHANGELOG.md](./CHANGELOG.md)。

```text
InkPages/
├── assets/             内置字体和第三方许可证
├── src/                编辑、分页、渲染、存储、导出和界面样式
├── tests/              自动测试
├── index.html          页面入口
├── favicon.svg         网站图标
├── server.mjs          无依赖的本地服务器
├── package.json        启动与测试命令
└── LICENSE             MIT 许可证
```

## 开源许可

项目代码沿用 [MIT License](./LICENSE)。Noto Serif SC 字体采用 [SIL OFL 1.1](./assets/fonts/OFL.txt)；Lucide / Feather 图标采用各自的 ISC / MIT 许可证。完整说明见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。
