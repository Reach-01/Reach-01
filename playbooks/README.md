# 企业软件试用手册

[下载交互版](https://github.com/Reach-01/Reach-01/raw/refs/heads/main/playbooks/fieldbook.html)　·　[打开工作室主页](https://github.com/Reach-01)

每次挑一个真实问题，问业务负责人三句话。**谁在等？谁来核对？什么结果必须停？** 打开交互版，选一组业务情景，先作判断，再下载一页试点单。默认复盘日是打开页面的七天后。打印前可以改日期、负责人、观察指标和验收条件。

## 先选问题

| 如果你听到的是这句话 | 企业实践 | 拿来就能试 |
| --- | --- | --- |
| 员工拿旧制度来问，助手敢不敢纠正？ | [Kakaku.com · Dify](https://tech-blog.tabelog.com/entry/advent-calendar-20241207) | [14 题验收包](policy-check) |
| 首响达标率 100%，怎么还有客户没等到回复？ | [Gojek · Metabase](https://www.metabase.com/case-studies/go-jek) | [两条只读 SQL](queue-review) |
| 两张申请单号一样，能让系统直接处理吗？ | [Delivery Hero · n8n](https://n8n.io/case-studies/delivery-hero/) | [手动工作流 JSON](request-review) |
| AI 日报少算 900 元，是模型漏写还是数据没给全？ | [LINE Ads · Langfuse](https://techblog.lycorp.co.jp/en/ai-agent-ad-report-automation) | [日报追查演练](report-review.md) |
| 客户转给财务后无人接单，下一次回复归谁？ | [FairDee · Chatwoot](https://www.chatwoot.com/case-studies/fair-dee) | [客服交接演练](inbox-review.md) |

**团队自述**由使用方工程团队发布。**厂商案例**由软件提供方发布，保留了公司和原文，读者可以自行判断适用性。这里选的是有具体流程、具名企业与可查出处的实践。公开案例无法证明每种部署方式、版本和客户都能获得同样结果。

## 01　制度问答 · Dify

[Kakaku.com · 团队自述](https://tech-blog.tabelog.com/entry/advent-calendar-20241207)　·　[GitHub 原项目](https://github.com/langgenius/dify)　·　[项目许可](https://github.com/langgenius/dify/blob/main/LICENSE)

团队把财务制度接进问答助手，报告财务部门处理咨询的时间减少约 15%。原文只涉及特定部门的处理时间。模型调用和企业数据流向需要另行评估。

**怎么试**　只把虚构手册放进测试知识库。用新会话逐题提问，再由制度负责人复核引用和结论。

**验收建议**　每题有复核说明，14 题全部通过才进入下一轮。遇到引用废止条款、泄露个人信息或编造未提供的事实，先暂停排查。

[打开14 题验收包](policy-check)　·　[下载离线复核网页](https://github.com/Reach-01/Reach-01/raw/refs/heads/main/playbooks/policy-check/review.html)

## 02　经营周报 · Metabase

[Gojek · 厂商案例](https://www.metabase.com/case-studies/go-jek)　·　[GitHub 原项目](https://github.com/metabase/metabase)　·　[项目许可](https://github.com/metabase/metabase/blob/master/LICENSE.txt)

团队通过仪表盘订阅共享每日指标，包括前一天关掉了多少客服工单。案例介绍报表的实际用法。下面的首响期限和积压定义由工作室制定。

**怎么试**　用 13 张样例工单复算周报。先对期初、新收、结案和期末，再从明细追到每一张超时单。

**验收建议**　期初未结加新收减结案等于期末未结，每张逾期单都能定位。遇到指标无法复算、历史遗留漏计或汇总与明细不符，先暂停排查。

[打开两条只读 SQL](queue-review)　·　[周报 SQL](queue-review/query.sql)　·　[积压明细 SQL](queue-review/backlog.sql)

## 03　流程自动化 · n8n

[Delivery Hero · 厂商案例](https://n8n.io/case-studies/delivery-hero/)　·　[GitHub 原项目](https://github.com/n8n-io/n8n)　·　[项目许可](https://github.com/n8n-io/n8n/blob/master/LICENSE.md)

账号恢复流程保留经理审批。员工平均被锁定的时间从 35 分钟降至 20 分钟。节省的是等待时间，不能直接换成工资节省。演练只分流申请，不恢复账号。

**怎么试**　在隔离测试环境手动跑 10 条申请。对照原始行号检查每一条如何分流，以及哪些必须由人处理。

**验收建议**　10 行均有唯一处理状态，重复单都暂缓，审批遗漏为零。遇到误发通知、自动授权，或把缺项申请当成可执行指令，先暂停排查。

[打开手动工作流 JSON](request-review)　·　[下载工作流](https://github.com/Reach-01/Reach-01/raw/refs/heads/main/playbooks/request-review/request-review.json)

## 04　AI 日报质检 · Langfuse

[LINE Ads · 团队自述](https://techblog.lycorp.co.jp/en/ai-agent-ad-report-automation)　·　[GitHub 原项目](https://github.com/langfuse/langfuse)　·　[项目许可](https://github.com/langfuse/langfuse/blob/main/LICENSE)

工程团队用一条追踪记录串起指标计算、工具调用、分段生成和评估，定位日报遗漏发生的环节。Langfuse 负责追踪和评估。原文没有单独量化它带来的回报。

**怎么试**　把原始指标、筛选结果、模型输入与摘要逐步比对。运营独立复算总数，工程师标出编号从哪一步消失。

**验收建议**　逐行核对无重复无缺失，三项总指标均可由原表复算。遇到任一渠道丢失或关键数字与可信底表不符，先暂停排查。

[打开日报追查演练](report-review.md)

## 05　客服协作 · Chatwoot

[FairDee · 厂商案例](https://www.chatwoot.com/case-studies/fair-dee)　·　[GitHub 原项目](https://github.com/chatwoot/chatwoot)　·　[项目许可](https://github.com/chatwoot/chatwoot/blob/develop/LICENSE)

FairDee 接入 LINE，厂商案例记录了 180 多名客服的使用情况，并收录联合创始人的评价。这是使用规模，不能据此推断提效比例。演练采用自定的接单和回访时限。

**怎么试**　两人分扮交班客服和接班主管。按时间线复盘五段对话，分别核算人工首回、接单和承诺回访。

**验收建议**　每条未结会话都有负责人和下一次反馈时间，超时项全部列出。遇到客户问题没有负责人、承诺过期，或未经核对答复扣款争议，先暂停排查。

[打开客服交接演练](inbox-review.md)

## 验证范围

- 交互版的情景切换、作答、编辑和试点单导出使用 Node.js 内存 DOM 测试。在此目录运行 `node --test fieldbook.test.cjs`。
- 制度问答用人工编写的样例，在本地交叉核对了网页和 Python 汇总。客服查询在 SQLite 内存数据库运行。IT 工作流测试了节点脚本和连接结构。两份桌面演练含虚构的业务记录与核对答案。
- 尚未连接这五个第三方生产系统。演练文件由 Reach Studio 独立编写，未复用客户数据、专有配置或第三方软件发行包。各项目授权条件不同，部署、嵌入或商用前请查看拟用版本的许可。

## 一周后如何复盘

把本次问题出现的频率、处理时间、错误与复核成本记下来。先核对质量和影响范围，再看能否取消某笔实际支出。没有足够样本时，保留试验记录，别把一周结果直接外推全年。

[用 Pilot Ledger 拆开核算现金、时间和质量](../products/pilot-ledger)
