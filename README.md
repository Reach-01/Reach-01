![Reach · AI 应用与业务自动化，四件工具分别用于文档检索、文本去标识、订单对账和设备读数检查](https://raw.githubusercontent.com/Reach-01/Reach-01/main/assets/reach.svg)

## 你好，我是 Reach

我做 **AI 应用和业务自动化**，接触过物流单证、企业知识库和设备数据采集。我喜欢把工作里容易漏掉的细节，做成可以亲手验证的小工具。

这里放了四个小工具。前三个下载后用浏览器打开就能试，第四个附了可以直接看的检查报告。示例数据全部虚构。

| 你遇到的问题 | 工具与示例 | 直接试用 |
| --- | --- | --- |
| 同事说“网约车”，制度写“打车”，怎么查到原文？ | [**寻页**](https://github.com/Reach-01/Reach-01/tree/main/tools/page-finder) · 查文档，复制原文和行号 | [下载 HTML](https://github.com/Reach-01/Reach-01/raw/refs/heads/main/tools/page-finder/page-finder.html) |
| 想让 AI 整理跟进记录，怎么遮掉联系方式，又能分清同一个人？ | [**隐墨**](https://github.com/Reach-01/Reach-01/tree/main/tools/ink-veil) · 相同信息沿用同一编号 | [下载 HTML](https://github.com/Reach-01/Reach-01/raw/refs/heads/main/tools/ink-veil/ink-veil.html) |
| 两张表都合计 3,015.90 元，为什么有 5 项要复核？ | [**对账笺**](https://github.com/Reach-01/ledger-pair) · 对比订单和到账，导出差异 | [下载 HTML](https://github.com/Reach-01/ledger-pair/raw/refs/heads/main/ledger-pair.html) |
| 电表刚发来消息，怎么还缺读数？ | [**Meter Check**](https://github.com/Reach-01/Reach-01/tree/main/tools/meter-check) · 分开看上报时间和有效读数时间 | [看检查报告](https://github.com/Reach-01/Reach-01/blob/main/tools/meter-check/examples/report.md) |

三个网页工具都在本地处理文件，无需账号或 API Key。隐墨按规则替换文字，分享前请人工复核。

## 一个可以复现的检索实验

> 网约车报销要带哪些材料？

在寻页的虚构资料里，直接搜这句话，**一条也找不到**。打开「检索别名」，启用 `网约车=打车`，第一条结果就会指向《差旅指南》第 7 至 8 行。

> 出差打车需要同时提交电子发票和平台行程单。行程单应列明上下车地点、时间与金额。

这一步只扩展检索词，原文和行号保持不变。做知识库时，我会把这样的漏检问题留作测试，下次调完排序再跑一遍。

[查看检索实现](https://github.com/Reach-01/Reach-01/blob/main/tools/page-finder/page-finder.html) · [查看回归测试](https://github.com/Reach-01/Reach-01/blob/main/tools/page-finder/page-finder.test.cjs)

## 一起拆个问题

如果你每周都要重复查资料、核对表格或排查数据，欢迎[留下一个具体场景](https://github.com/Reach-01/Reach-01/issues/new/choose)。写下你手里有什么、哪一步最费时间、希望最后拿到什么。用两三行虚构数据举例就好，请勿上传真实客户信息和公司文件。
