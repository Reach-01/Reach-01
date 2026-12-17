# Signal Desk · 从讨论到发布稿

**过去 7 天，多出来的讨论来自几家社区？它们讨论的是同一件事吗？**

把你关注的 RSS、Atom 和 CSV 汇总到本地，按主题比较近两周，在 30 天图上回看变化，再打开出处判断值不值得写。选题、核对、编辑、导出在同一个离线工作台完成。

[下载可操作样刊](https://github.com/Reach-01/Reach-01/raw/refs/heads/main/products/signal-desk/examples/sample-studio.html) · [数据格式与排序](docs/method.md) · [采集边界](docs/feeds.md)

## 先试样刊

下载 HTML 后双击打开。若浏览器打开的是源码，可在[文件页](examples/sample-studio.html)选择 **Download raw file**。内置 76 条虚构记录，仅供演示。选中「AI 编程」后，能看到近 7 天的记录从 4 条变为 10 条。切换到「知识库」，同一时期则从 5 条变为 4 条。

点选来源后可以核对题目。样例链接是占位地址，真实工作区会指向输入中的原始链接。可在编辑器中改写标题和正文，导出带来源的文章 HTML、Markdown，或复制社交帖。切换主题保留本页修改，关闭前请导出。

## 生成自己的版本

Python 3.11+，只使用标准库。下载[工作室源码包](https://github.com/Reach-01/Reach-01/archive/refs/heads/main.zip)，进入 `products/signal-desk`。

```sh
python desk.py --demo
python desk.py --csv my-posts.csv --topics examples/topics.json --archive my-feed.sqlite --out my-studio.html
```

CSV 需包含 `published_at,source,title,url,engagement`。日期可以是 YYYY-MM-DD 或带时区的时间。互动量未知时填 0。建议先照着[示例主题](examples/topics.json)为自己的赛道写一组关键词。

从公开订阅源建立连续记录时，将下方的示意地址换成可直接返回 RSS 或 Atom 的真实 HTTPS 地址。可重复使用 `--feed` 和 `--csv`，每次都使用同一历史库，按链接去重。不同分析项目请使用独立的库。

```sh
python desk.py --feed https://example.org/feed.xml --archive my-feed.sqlite --topics examples/topics.json
python desk.py --archive my-feed.sqlite --as-of 2026-12-17 --out replay.html
```

截止日按 UTC 计算，默认当天，含当天向前共 30 天。短订阅源只提供最近若干条记录。初次接入若要看足 30 天，请先导入历史 CSV。缺失日期可能是未采到数据，不能直接理解为无人关注。未采到新记录且存在历史时，可以重新生成历史视图，采集警告会写到终端。

## 可选本地 AI 初稿

默认草稿由可复核的统计句和标题摘录组成。若已有本地聊天补全服务，可额外指定模型名，只给前几个非空主题生成草稿。

```sh
python desk.py --archive my-feed.sqlite --model YOUR_LOCAL_MODEL --port 11434 --ai-limit 2
```

接口固定为 `http://127.0.0.1:<端口>/v1/chat/completions`，需接受 chat completions 请求并在消息内容中返回 JSON 文本。程序发送主题、统计数字、编号、标题与日期，未附原文链接、正文和工作室密钥。请确认本机服务自身不会把请求转发到你不希望使用的地方。

模型未运行、响应无效或引用编号越界时保留本地初稿。引用编号存在并不证明推断正确，发布前请回到原文核实。工作台不会替你发帖，导出的静态文章可以交给已有站点发布。

## 验证与边界

```sh
python -B -m unittest
node --test test_studio.cjs
```

Python 测试覆盖采集、归档、去重、时间窗口和本地模型接口。Node.js 22 用于测试离线编辑器及导出，不是日常生成工作台的必需依赖。

- 一个链接可匹配多个主题，不宜把主题数量相加当成总量。不同平台的互动机制不同，互动数不用于跨平台加权。
- 不读取登录后的内容，不抓文章正文，不推算全网热度。只处理你有权使用的内容。
- 每次生成会替换指定输出 HTML。编辑器中的未导出修改不会回写到数据源。原始链接和标题会进入工作台，分享前请检查内容。
