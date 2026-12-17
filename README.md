![Reach Studio · Tools for business decisions](https://raw.githubusercontent.com/Reach-01/Reach-01/main/assets/reach-studio.svg)

我叫 Reach，独立开发者。这里收集企业公开分享过的做法，也放我做的工具。你可以带着一个具体问题来，拿走一份能在周会上讨论的结果。

**[下载完整体验包 · ZIP](https://github.com/Reach-01/Reach-01/raw/refs/heads/main/downloads/Reach-Studio-Fieldkit.zip)**　　[只看 5 个企业案例](https://github.com/Reach-01/Reach-01/tree/main/playbooks)　　[提一个业务问题](https://github.com/Reach-01/Reach-01/issues/new/choose)

解压后双击 `START.html`。填试点单、读手册和试用 4 个 HTML 示例都可以离线完成。看案例原文需要联网，接入第三方平台另需相应环境。

## 这些企业把软件用在了哪里？

| 团队与实践 | GitHub 原项目 | 我做的配套演练 |
| --- | --- | --- |
| [Kakaku.com](https://tech-blog.tabelog.com/entry/advent-calendar-20241207) · 减少财务制度的重复咨询 | [Dify](https://github.com/langgenius/dify) | [14 题知识库验收](https://github.com/Reach-01/Reach-01/tree/main/playbooks/policy-check) |
| [Gojek](https://www.metabase.com/case-studies/go-jek) · 每天查看已结客服工单 | [Metabase](https://github.com/metabase/metabase) | [周报与积压明细 SQL](https://github.com/Reach-01/Reach-01/tree/main/playbooks/queue-review) |
| [Delivery Hero](https://n8n.io/case-studies/delivery-hero/) · 账号恢复保留经理审批 | [n8n](https://github.com/n8n-io/n8n) | [申请分流工作流](https://github.com/Reach-01/Reach-01/tree/main/playbooks/request-review) |
| [LINE Ads](https://techblog.lycorp.co.jp/en/ai-agent-ad-report-automation) · 追查 AI 广告日报漏项 | [Langfuse](https://github.com/langfuse/langfuse) | [逐步排查错误日报](https://github.com/Reach-01/Reach-01/blob/main/playbooks/report-review.md) |
| [FairDee](https://www.chatwoot.com/case-studies/fair-dee) · 集中处理 LINE 客服消息 | [Chatwoot](https://github.com/chatwoot/chatwoot) | [五段客服交接演练](https://github.com/Reach-01/Reach-01/blob/main/playbooks/inbox-review.md) |

Kakaku.com 和 LINE Ads 的文章由使用团队撰写，其余三篇是厂商发布的客户案例。右栏是我根据业务问题独立设计的练习，使用虚构数据。企业案例只说明原项目的使用经历。

<details>
<summary><b>试一道题　AI 日报说每单成本 42 元，为什么财务算出 50 元？</b></summary>

| 渠道 | 花费 | 成交 | 处理记录 |
| --- | ---: | ---: | --- |
| 搜索 | ¥1,200 | 30 单 | 正常写入日报 |
| 推荐 | ¥900 | 20 单 | 正常写入日报 |
| 直播 | ¥500 | 0 单 | 生成前被筛掉 |
| 短视频 | ¥400 | 10 单 | 传给了模型，摘要里没有 |

日报只用了前两行，2,100 ÷ 50 得到 42。底表四行合计 3,000 ÷ 60 得到 50。**一个漏项发生在筛选，一个发生在生成。** 先保留有花费的渠道，再逐行检查输出。总额直接从底表算，发送前核对渠道是否齐全。

[带团队做完整演练](https://github.com/Reach-01/Reach-01/blob/main/playbooks/report-review.md)

</details>

## 现场能试的四个工具

| 周会上要回答的问题 | 打开项目 | 下载 HTML |
| --- | --- | --- |
| AI 省了 100 个工时，为什么这个月还多花了 2,340 元？ | [Pilot Ledger · 试点评估](https://github.com/Reach-01/Reach-01/tree/main/products/pilot-ledger) | [分开核算现金与工时](https://github.com/Reach-01/Reach-01/raw/refs/heads/main/products/pilot-ledger/pilot-ledger.html) |
| 期末还剩 19 万元，中间哪一天会低于储备？ | [CashWeek · 13 周资金日历](https://github.com/Reach-01/Reach-01/tree/main/products/cash-week) | [模拟回款推迟](https://github.com/Reach-01/Reach-01/raw/refs/heads/main/products/cash-week/cash-week.html) |
| 客户临时加了英文版，报价和交期要改多少？ | [ScopeDelta · 项目变更](https://github.com/Reach-01/scope-delta) | [选择增减项](https://github.com/Reach-01/scope-delta/raw/refs/heads/main/examples/client-preview.html) |
| 同一个话题出现很多次，是热度上升还是重复转载？ | [Signal Desk · 选题工作台](https://github.com/Reach-01/Reach-01/tree/main/products/signal-desk) | [编辑 30 天样刊](https://github.com/Reach-01/Reach-01/raw/refs/heads/main/products/signal-desk/examples/sample-studio.html) |

表里的数字来自演示数据。ScopeDelta 提供客户体验页，Signal Desk 提供可编辑样刊。完整工作台和接入方式见各项目说明。

---

**想一起打磨一个场景？** [告诉我上一次卡在哪一步](https://github.com/Reach-01/Reach-01/issues/new/choose)，附上一个虚构例子和你希望看到的结果。反馈公开可见，请勿提交公司原件、密钥或个人信息。

[更多工具与工程实验](https://github.com/Reach-01/Reach-01/tree/main/tools)　·　[体验包清单和校验值](https://github.com/Reach-01/Reach-01/tree/main/downloads)
